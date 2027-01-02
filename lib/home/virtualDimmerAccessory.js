'use strict';

/** A HomeKit dimmer representing the lights assigned to one remote wheel channel. */
class VirtualDimmerAccessory {
  constructor({ accessory, hap, setState }) {
    this.accessory = accessory;
    this.hap = hap;
    this.setState = setState;
  }

  update({ name, lights }) {
    const { Service, Characteristic } = this.hap;
    this.accessory.getService(Service.AccessoryInformation)
      .setCharacteristic(Characteristic.Manufacturer, 'Matter Unlock')
      .setCharacteristic(Characteristic.Model, 'Virtual wheel dimmer')
      .setCharacteristic(Characteristic.SerialNumber, this.accessory.UUID);

    const service = this.accessory.getService(Service.Lightbulb)
      ?? this.accessory.addService(Service.Lightbulb, name, 'wheel-dimmer');
    service.setCharacteristic(Characteristic.Name, name);

    const available = lights.filter((light) => light && light.on !== undefined);
    const on = available.some((light) => light.on);
    const levels = available.filter((light) => light.on && typeof light.brightness === 'number');
    const brightness = levels.length
      ? Math.round(levels.reduce((sum, light) => sum + light.brightness, 0) / levels.length)
      : 0;

    service.updateCharacteristic(Characteristic.On, on);
    service.updateCharacteristic(Characteristic.Brightness, Math.max(0, Math.min(100, brightness)));

    service.getCharacteristic(Characteristic.On).onSet(async (value) => {
      await this.setState({ on: Boolean(value) });
    });
    service.getCharacteristic(Characteristic.Brightness).onSet(async (value) => {
      const level = Math.max(0, Math.min(100, Number(value)));
      if (level === 0) {
        await this.setState({ on: false });
      } else {
        await this.setState({ on: true, brightness: level });
      }
    });
  }
}

module.exports = { VirtualDimmerAccessory };
