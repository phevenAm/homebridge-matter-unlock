'use strict';

const { EventEmitter } = require('node:events');
const {
  Environment, ServerNode, ControllerBehavior, ChangeNotificationService, ClientNode, ObserverGroup, Seconds,
} = require('@matter/main');
const { FabricAuthority } = require('@matter/main/protocol');
const { describeNode } = require('./describe');
const { pairingOptions, explainPairingError } = require('./pairing');

const FABRIC_LABEL = 'Homebridge Matter Unlock';
const PAIR_TIMEOUT_SECONDS = 90;

/**
 * Owns the Matter connection: adding, removing and listing devices.
 *
 * Emits 'changed' when a device's details change, and 'switch-event' when a remote is used.
 */
class MatterController extends EventEmitter {
  constructor({ storagePath, log }) {
    super();
    this.storagePath = storagePath;
    this.log = log;
    this.pairing = { status: 'idle' };
    this.watched = new Map();
  }

  async start() {
    const environment = Environment.default;
    environment.vars.set('storage.path', this.storagePath);

    this.node = await ServerNode.create(
      ServerNode.RootEndpointWithoutGroupcast.with(ControllerBehavior),
      {
        environment,
        id: 'controller',
        commissioning: { enabled: false },
        controller: { adminFabricLabel: FABRIC_LABEL, ble: false },
        subscriptions: { persistenceEnabled: false },
      },
    );
    const authority = await this.node.env.load(FabricAuthority);
    await authority.defaultFabric({ adminFabricLabel: FABRIC_LABEL });

    this.node.env.get(ChangeNotificationService).change.on((change) => this.#onChange(change));
    for (const peer of this.node.peers.commissioned) {
      this.#watch(peer);
    }
    this.node.peers.added.on((peer) => this.#watch(peer));
    this.node.peers.deleted.on((peer) => {
      this.watched.get(peer)?.close();
      this.watched.delete(peer);
      this.emit('changed');
    });

    await this.node.start();
  }

  async stop() {
    await this.node?.close();
  }

  /** Every device whose details have loaded, as plain data. */
  devices() {
    return (this.node?.peers.commissioned ?? [])
      .filter((peer) => peer.lifecycle.isSeeded)
      .map((peer) => describeNode(peer));
  }

  /** Every device that has been added, including any still loading. */
  ids() {
    return (this.node?.peers.commissioned ?? []).map((peer) => String(peer.peerAddress.nodeId));
  }

  /** The live Matter endpoint for a light or button, or undefined if it has gone. */
  endpoint(deviceId, endpointNumber) {
    const peer = this.peer(deviceId);
    if (!peer?.lifecycle.isSeeded) {
      return undefined;
    }
    return [...peer.endpoints].find((endpoint) => endpoint.number === endpointNumber);
  }

  isConnected(deviceId) {
    return this.peer(deviceId)?.lifecycle.isConnected ?? false;
  }

  /** Starts adding a device. Progress shows up in `this.pairing`. */
  pair(code) {
    if (this.pairing.status === 'working') {
      throw new Error('Already adding a device. Wait for that one to finish.');
    }
    const options = pairingOptions(code);
    this.pairing = { status: 'working' };
    this.emit('changed');

    this.#commission(options).then(
      (device) => {
        this.pairing = { status: 'done', deviceId: device.id, name: device.name };
        this.log.info(`Added ${device.name}`);
      },
      (error) => {
        this.pairing = { status: 'failed', message: explainPairingError(error) };
        this.log.warn(`Could not add the device: ${error?.message ?? error}`);
      },
    ).finally(() => this.emit('changed'));
  }

  /** Removes our access. The device stays in Apple Home. */
  async remove(deviceId) {
    const peer = this.peer(deviceId);
    if (!peer) {
      return;
    }
    if (peer.lifecycle.isConnected) {
      try {
        await peer.decommission();
      } catch (error) {
        this.log.debug(`Clean removal failed, removing locally: ${error.message}`);
      }
    }
    if (this.peer(deviceId)) {
      await this.peer(deviceId).delete();
    }
    this.emit('changed');
  }

  async #commission(options) {
    const peer = await this.node.peers.commission({
      ...options,
      discoveryCapabilities: { onIpNetwork: true, ble: false },
      timeout: Seconds(PAIR_TIMEOUT_SECONDS),
      // Home-made devices have test certificates. You typed this device's own code, so allow them.
      onAttestationFailure: (findings) => {
        this.log.debug(`Certificate notes: ${findings.map((f) => f.message).join('; ')}`);
        return true;
      },
    });
    if (!peer.lifecycle.isSeeded) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('The device was added but did not send its details.')), 60_000);
        peer.lifecycle.seeded.once(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    return describeNode(peer);
  }

  /** The Matter node itself. */
  peer(deviceId) {
    return this.node?.peers.commissioned.find((peer) => String(peer.peerAddress?.nodeId) === deviceId);
  }

  #watch(peer) {
    if (this.watched.has(peer)) {
      return;
    }
    const observers = new ObserverGroup();
    observers.on(peer.lifecycle.connectionStateChanged, () => this.emit('changed'));
    observers.on(peer.lifecycle.seeded, () => this.emit('changed'));
    this.watched.set(peer, observers);
  }

  #onChange(change) {
    const peer = change.endpoint.ownerOfType(ClientNode.RootEndpoint);
    if (!(peer instanceof ClientNode) || !peer.peerAddress) {
      return;
    }
    if (change.kind === 'update') {
      this.emit('changed');
      return;
    }
    if (change.kind !== 'event' || change.behavior.id !== 'switch') {
      return;
    }
    // When a remote reconnects it first sends the presses we missed. Acting on those would
    // make lights change by themselves, so only presses on a live connection count.
    if (!peer.lifecycle.isConnected) {
      return;
    }
    this.emit('switch-event', {
      deviceId: String(peer.peerAddress.nodeId),
      endpoint: change.endpoint.number,
      name: change.event.propertyName,
      data: change.payload ?? {},
    });
  }
}

module.exports = { MatterController };
