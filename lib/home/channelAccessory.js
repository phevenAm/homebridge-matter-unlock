'use strict';

/** A virtual dimmer in Apple Home representing one BILRESA wheel channel. */
class ChannelAccessory {
  constructor({ accessory, hap, engine, deviceId, controlId }) {
    this.accessory = accessory;
    this.hap = hap;
    this.engine = engine;
    this.deviceId = deviceId;
    this.controlId = controlId;
    this.state = { on: false, brightness: 100, available: false, canWarm: false, colorTemperatureMireds: 370 };

    const service = accessory.getService(hap.Service.Lightbulb)
      ?? accessory.addService(hap.Service.Lightbulb, accessory.displayName);
    service.getCharacteristic(hap.Characteristic.On)
      .onGet(() => this.state.on)
      .onSet((on) => this.#set({ on: Boolean(on) }));
    service.getCharacteristic(hap.Characteristic.Brightness)
      .onGet(() => this.state.brightness)
      .onSet((brightness) => this.#set({ on: Number(brightness) > 0, brightness: Math.round(brightness) }));
  }

  update(device, control) {
    const name = (control.setup.channelName || `${device.name} ${control.name}`).slice(0, 64);
    const nextState = {
      on: Boolean(control.channelState?.on),
      brightness: Math.max(0, Math.min(100, Math.round(control.channelState?.brightness ?? this.state.brightness))),
      available: Boolean(control.channelState?.available),
      canWarm: Boolean(control.channelState?.canWarm),
      colorTemperatureMireds: Math.round(control.channelState?.colorTemperatureMireds ?? this.state.colorTemperatureMireds),
    };
    const signature = JSON.stringify([name, device.maker, device.firmware, nextState]);
    if (signature === this.signature) return false;
    this.signature = signature;
    this.accessory.displayName = name;
    this.accessory.context.deviceId = device.id;
    this.accessory.context.controlId = control.id;
    this.accessory.getService(this.hap.Service.AccessoryInformation)
      .setCharacteristic(this.hap.Characteristic.Manufacturer, device.maker || 'Unknown')
      .setCharacteristic(this.hap.Characteristic.Model, 'BILRESA wheel channel')
      .setCharacteristic(this.hap.Characteristic.SerialNumber, `${device.id}-${control.id}`)
      .setCharacteristic(this.hap.Characteristic.FirmwareRevision, device.firmware || '1.0');
    this.state = nextState;
    const service = this.accessory.getService(this.hap.Service.Lightbulb);
    service.updateCharacteristic(this.hap.Characteristic.On, this.state.on);
    service.updateCharacteristic(this.hap.Characteristic.Brightness, this.state.brightness);
    service.updateCharacteristic(this.hap.Characteristic.StatusFault,
      this.state.available ? this.hap.Characteristic.StatusFault.NO_FAULT : this.hap.Characteristic.StatusFault.GENERAL_FAULT);
    if (this.state.canWarm && this.hap.Characteristic.ColorTemperature) {
      const temperature = service.getCharacteristic(this.hap.Characteristic.ColorTemperature);
      if (!this.hasTemperatureHandler) {
        temperature.onGet(() => this.state.colorTemperatureMireds)
          .onSet((mireds) => this.#set({ colorTemperatureMireds: Math.round(mireds) }));
        this.hasTemperatureHandler = true;
      }
      service.updateCharacteristic(this.hap.Characteristic.ColorTemperature, this.state.colorTemperatureMireds);
    }
    return true;
  }

  async #set(changes) {
    if (!this.state.available) {
      throw new Error('The assigned lights are not currently reachable.');
    }
    await this.engine.request('setChannel', {
      deviceId: this.deviceId,
      controlId: this.controlId,
      changes,
    });
    if (changes.on !== undefined) this.state.on = changes.on;
    if (changes.brightness !== undefined) this.state.brightness = changes.brightness;
    if (changes.colorTemperatureMireds !== undefined) this.state.colorTemperatureMireds = changes.colorTemperatureMireds;
  }
}

module.exports = { ChannelAccessory };
