'use strict';

/** One remote in Apple Home: a button for each channel, and its battery. */
class RemoteAccessory {
  constructor({ accessory, hap }) {
    this.accessory = accessory;
    this.hap = hap;
  }

  /** The buttons a remote should have in Apple Home, in order. */
  static buttonsFor(device) {
    return device.controls.flatMap((control) => {
      const press = {
        id: `${control.id}-press`,
        name: control.name,
        canDouble: control.canDouble,
        canHold: control.canHold,
      };
      const hasTurns = control.up !== undefined && device.showTurnsInHome;
      return hasTurns
        ? [
          press,
          { id: `${control.id}-up`, name: `${control.name} up` },
          { id: `${control.id}-down`, name: `${control.name} down` },
        ]
        : [press];
    });
  }

  update(device) {
    const { Service, Characteristic } = this.hap;

    this.accessory.getService(Service.AccessoryInformation)
      .setCharacteristic(Characteristic.Manufacturer, device.maker || 'Unknown')
      .setCharacteristic(Characteristic.Model, device.model || 'Matter remote')
      .setCharacteristic(Characteristic.SerialNumber, device.serial || device.id)
      .setCharacteristic(Characteristic.FirmwareRevision, device.firmware || '1.0');

    const label = this.accessory.getService(Service.ServiceLabel) ?? this.accessory.addService(Service.ServiceLabel);
    label.setCharacteristic(
      Characteristic.ServiceLabelNamespace,
      Characteristic.ServiceLabelNamespace.ARABIC_NUMERALS,
    );

    const buttons = RemoteAccessory.buttonsFor(device);
    this.#removeOldButtons(new Set(buttons.map((button) => button.id)));
    buttons.forEach((button, index) => this.#updateButton(button, index + 1));

    if (device.battery !== undefined) {
      const battery = this.accessory.getService(Service.Battery) ?? this.accessory.addService(Service.Battery);
      battery.updateCharacteristic(Characteristic.BatteryLevel, Math.min(100, device.battery));
      battery.updateCharacteristic(
        Characteristic.StatusLowBattery,
        device.battery <= 10
          ? Characteristic.StatusLowBattery.BATTERY_LEVEL_LOW
          : Characteristic.StatusLowBattery.BATTERY_LEVEL_NORMAL,
      );
    }
  }

  press(buttonId, press) {
    const { Service, Characteristic } = this.hap;
    const values = {
      single: Characteristic.ProgrammableSwitchEvent.SINGLE_PRESS,
      double: Characteristic.ProgrammableSwitchEvent.DOUBLE_PRESS,
      long: Characteristic.ProgrammableSwitchEvent.LONG_PRESS,
    };
    this.accessory.getServiceById(Service.StatelessProgrammableSwitch, buttonId)
      ?.getCharacteristic(Characteristic.ProgrammableSwitchEvent)
      .sendEventNotification(values[press]);
  }

  #updateButton({ id, name, canDouble, canHold }, index) {
    const { Service, Characteristic } = this.hap;
    const { SINGLE_PRESS, DOUBLE_PRESS, LONG_PRESS } = Characteristic.ProgrammableSwitchEvent;

    const service = this.accessory.getServiceById(Service.StatelessProgrammableSwitch, id)
      ?? this.accessory.addService(Service.StatelessProgrammableSwitch, name, id);
    service.setCharacteristic(Characteristic.ServiceLabelIndex, index);
    service.getCharacteristic(Characteristic.ProgrammableSwitchEvent).setProps({
      validValues: [SINGLE_PRESS, ...(canDouble ? [DOUBLE_PRESS] : []), ...(canHold ? [LONG_PRESS] : [])],
    });
  }

  #removeOldButtons(keep) {
    const { Service } = this.hap;
    this.accessory.services
      .filter((service) => service.UUID === Service.StatelessProgrammableSwitch.UUID && !keep.has(service.subtype))
      .forEach((service) => this.accessory.removeService(service));
  }
}

module.exports = { RemoteAccessory };
