# Matter Unlock for Homebridge

Unlocks what Apple Home hides on Matter devices, mainly IKEA ones.

- **Scroll wheels dim lights.** Turn an IKEA BILRESA wheel to change brightness or warmth. All three channels work, each with its own lights.
- **Three virtual dimmers in Apple Home.** Each wheel channel can appear as its own dimmable light, so the Home app's brightness slider and the physical wheel control the same group.
- **Clean buttons in Apple Home.** One button for each channel, with single press, double press and hold. Not nine mystery buttons.
- **Choose what bulbs do when the power comes back.** On, off, or same as before. Some bulbs let you pick the brightness and warmth too.

Your devices stay in Apple Home. This plugin is added alongside it.

## What works

| Device | What you get |
| --- | --- |
| IKEA BILRESA scroll wheel | Dimming, warmth, press and hold, three optional virtual dimmers and channel buttons in Apple Home |
| IKEA BILRESA two-button | Press, double press, and hold to dim, for each button. Buttons in Apple Home |
| Other Matter buttons | Whichever of those the button supports |
| IKEA KAJPLATS and other Matter bulbs | Power-on settings, and can be controlled by a wheel |
| Matter plugs | Power-on on or off, and can be switched by a press |
| Hue lights | Can be controlled by a wheel, if you add the Hue Bridge with its Matter code |

The settings page only shows what each device says it supports.

## Install

You need Homebridge on Node 22 or newer, and a HomePod or Apple TV for Thread devices like IKEA's.

In the Homebridge **Terminal**:

```
cd /var/lib/homebridge && npm install github:phevenAm/homebridge-matter-unlock
```

Then open **Matter Unlock → Plugin Config** once, which switches it on, and restart Homebridge.

To update later, run the same command and restart.

## Add your devices

Do this for each bulb and remote:

1. In the **Home** app, open the device, then its settings.
2. Scroll down and tap **Turn On Pairing Mode**. Copy the code.
3. In Homebridge, open **Matter Unlock → Plugin Config**, paste the code and tap **Add**.

For a remote, press a button on it first to wake it up.

Then open a channel on your wheel and tick the lights it should control. Turn on **Show** under **Apple Home dimmer** to expose that group as a virtual dimmable light in Apple Home. Give it a room-friendly name. The Home app brightness slider and physical wheel then control the same assigned lights. If every light in the group supports adjustable white, Apple Home also gets its colour-temperature control. Changes work straight away.

On the two-button switch, tick the lights under each button. Holding button 1 makes them brighter and holding button 2 makes them dimmer, unless you change it.

**Blink** makes a light flash, so you can tell which one it is.

## Good to know

- Power-on settings are saved on the bulb. They work even if Homebridge is off.
- The wheel needs Homebridge running, because Homebridge passes the turns to the lights.
- Your remote will be in Apple Home twice: its own nine-button version, and this one. Use this one for automations.
- Each virtual dimmer is a Homebridge accessory, not a real bulb. It controls the lights assigned to that wheel channel. Add the assigned Matter bulbs to this plugin as well as keeping them in Apple Home, so Homebridge can control them.
- If your remote already has actions set in Apple Home, clear them. Otherwise both will happen.

## If something goes wrong

**Thread devices can't be found.** IKEA devices use Thread, and your Homebridge computer has to accept the route your HomePod shares. Check these:

- The HomePod and the Homebridge computer are on the same network, not a guest one.
- IPv6 is on in your router.
- On a Raspberry Pi with an older system, run this once, then restart the Pi:

  ```
  printf 'net.ipv6.conf.all.accept_ra=2\nnet.ipv6.conf.default.accept_ra=2\nnet.ipv6.conf.all.accept_ra_rt_info_max_plen=64\nnet.ipv6.conf.default.accept_ra_rt_info_max_plen=64\n' | sudo tee /etc/sysctl.d/60-thread.conf
  ```

**"The device didn't keep that setting."** The device accepted the change, then ignored it. Update its firmware and try again.

**The wheel skips.** Press the wheel to check the right channel is lit, and try new batteries. Turn on **Extra detail in the log** by adding `"debug": true` to the plugin's settings in **JSON Config**.

## How the code is laid out

| Folder | What's in it |
| --- | --- |
| `lib/engine` | Talks Matter. Runs as its own process, so a problem here can't stop Homebridge. |
| `lib/home` | Shows the remote and virtual channel dimmers in Apple Home, and starts the engine. |
| `homebridge-ui` | The settings page. |
| `test` | Tests, with a pretend bulb and wheel on a pretend network. Run `npm test`. |

IKEA's wheel layout and click counting follow SmartThings' open source [Matter driver](https://github.com/SmartThingsCommunity/SmartThingsEdgeDrivers). Matter itself comes from [matter.js](https://github.com/matter-js/matter.js).

## Licence

MIT
