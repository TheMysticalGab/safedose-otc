# Wiring the SafeDose Box

How to connect every part of the box to the ESP32.

![Wiring diagram](wiring.svg)

Labels with the same name are the same wire: every **5V** goes to the power supply +, every **GND** goes to ground, and every **3V3** goes to the ESP32's 3V3 pin.

## Parts

| Part | Job | Notes |
|---|---|---|
| ESP32 DevKit (ESP-WROOM-32) | Runs the firmware, connects to Wi-Fi | 30- or 38-pin board both work |
| 5 V power supply, 2 A or more | Powers everything | A USB power brick with a breadboard adapter works |
| MG90S servo | Moves the lock bolt | Needs 5 V. Can draw close to 1 A when it starts moving |
| Push button | Child asks for a dose | Any momentary button |
| Reed switch + small magnet | Tells if the lid is open | Wire it so it connects only while the magnet is near. Magnet goes on the lid |
| Micro limit switch | Confirms the bolt is fully locked | Use the **COM** and **NO** tabs |
| HC-SR04 ultrasonic sensor | Sees if the bottle is in place | 5 V part. Needs the resistor divider below |
| 2.8" TFT touchscreen (ILI9341 + XPT2046) | Shows the pairing code and status | SPI version with touch |
| 1 kΩ and 2 kΩ resistors | Divider for the ultrasonic ECHO pin | 2.2 kΩ works instead of 2 kΩ |
| 470–1000 µF capacitor | Steadies the servo's power | Optional but recommended |
| Breadboard and jumper wires | Connections | |

## Pin table

| ESP32 pin | Connects to | Firmware setting | Reading |
|---|---|---|---|
| VIN (5V) | Power supply + | | |
| GND | Power supply − and every GND | | |
| 3V3 | TFT VCC and LED | | |
| GPIO 13 | Servo signal (orange) | `PIN_SERVO` | Output |
| GPIO 14 | Push button, other leg to GND | `PIN_BUTTON` | `LOW` = pressed |
| GPIO 27 | Reed switch, other wire to GND | `PIN_REED` | `LOW` = lid closed |
| GPIO 4 | Limit switch NO, COM to GND | `PIN_LOCK_SWITCH` | `LOW` = bolt locked |
| GPIO 26 | HC-SR04 TRIG | `PIN_US_TRIG` | Output |
| GPIO 25 | HC-SR04 ECHO, through the divider | `PIN_US_ECHO` | Input |
| GPIO 18 | TFT SCK and touch T_CLK | SPI clock | |
| GPIO 23 | TFT SDI (MOSI) and touch T_DIN | SPI data out | |
| GPIO 19 | TFT SDO (MISO) and touch T_DO | SPI data in | |
| GPIO 5 | TFT CS | `TFT_CS` | |
| GPIO 16 | TFT DC | `TFT_DC` | |
| GPIO 17 | TFT RESET | `TFT_RST` | |
| GPIO 21 | Touch T_CS | `TOUCH_CS` | |
| GPIO 22 | Touch T_IRQ | `TOUCH_IRQ` | `LOW` = touched |

The firmware already uses the servo, button and reed switch pins. The rest will be added with the sensors and screen.

The switches and the button need no resistors. The firmware turns on the ESP32's built-in pull-up resistors, so each pin reads `HIGH` until the switch connects it to GND.

### Reed switch terminals

Door-sensor reed switches with **COM, NC and NO** screw terminals don't all label NC and NO the same way. Use **COM** and whichever terminal connects only while the magnet is near. On the SafeDose kit, that's **NC**: COM goes to GND and NC goes to GPIO 27. To check, type `p` in the Serial Monitor and move the magnet; it should read "closed" when the magnet is near.

Wired this way, a broken or loose wire reads as an open lid and raises an alert, instead of failing silently.

### Pins to leave free

- **GPIO 6 to 11** are wired to the ESP32's flash memory. Using them crashes the board.
- **GPIO 0, 2, 12 and 15** decide how the board starts up. Wiring parts to them can stop it from booting or uploading.
- **GPIO 34 to 39** can only read, and have no pull-up resistors.

## Power

- **Never power the servo from the ESP32's 3V3 pin.** The servo needs 5 V, and its current spikes would reset the ESP32.
- **Join every ground.** The power supply −, the ESP32 GND and every part's GND must all connect. Without a shared ground, signals have nothing to measure against, and the servo jitters or the sensors read nonsense.
- **Unplug VIN while USB is connected.** When you upload code over USB, disconnect the wire from the power supply + to VIN, and keep the supply connected to the servo and sensors. Feeding power into the board from both sides at once can damage the board or your computer's USB port.
- **Add the capacitor across the servo's power.** Put the 470–1000 µF capacitor between 5V and GND, close to the servo. The longer leg (+) goes to 5V. It covers the servo's current spike when it starts moving.

## Placing the ultrasonic sensor

The sensor sits on one inside wall of the box and points straight at the opposite wall, at the height of the bottle.

```text
   ┌────────────────────────────┐
   │ [HC-SR04] )))   ▐bottle▌   │   bottle in place: echo comes back early
   │                            │   (shorter than the distance to the wall)
   │ [HC-SR04] )))))))))))))))) │   no bottle: echo comes back from the far wall
   └────────────────────────────┘
```

- With the box empty, the sensor measures the distance to the far wall. Anything noticeably closer than that means the bottle is in place. The firmware will measure the empty box once, so you don't need to type in the distance.
- The HC-SR04 can't measure closer than about 2 cm. Leave at least 3 cm between the sensor and where the bottle stands.
- Its beam spreads out at about 15°. Keep the bottle in the middle of the beam, and keep other objects out of it.

## Ultrasonic ECHO divider

The HC-SR04 runs on 5 V, so its ECHO pin sends back 5 V pulses. ESP32 pins handle at most 3.3 V. Two resistors bring the signal down:

```text
HC-SR04 ECHO ──[ 1 kΩ ]──┬──── GPIO 25
                         │
                      [ 2 kΩ ]
                         │
                        GND
```

5 V × 2 kΩ ÷ (1 kΩ + 2 kΩ) ≈ 3.3 V. TRIG needs no divider, because the ESP32's 3.3 V signal is enough for the sensor.

You can skip the divider by using an **HC-SR04P** or **RCWL-1601**, which run on 3.3 V. Connect their VCC to 3V3 instead of 5V.

## Building it, one part at a time

Add one part, test it, then move on. When something goes wrong, you'll know which wire to check.

1. **ESP32 alone.** Plug in USB and upload the firmware. The Serial Monitor (115200 baud) should show the startup messages.
2. **Power rails.** Connect the supply to the breadboard rails and join its GND to the ESP32 GND.
3. **Servo.** Wire it to GPIO 13, 5V and GND. On startup the firmware moves it to the locked position. Until the reed switch is wired, the firmware reads the lid as open and prints an "Unauthorized lid opening" alert. That's expected at this stage.
4. **Button and reed switch.** Wire them to GPIO 14 and 27. With the current firmware, pressing the button unlocks the box, and holding a magnet near the reed switch counts as the lid closing.
5. **Limit switch.** Mount it so the bolt presses its lever when fully locked, then wire it to GPIO 4.
6. **Bottle sensor.** Wire the HC-SR04 with the divider, and mount it as shown above.
7. **Touchscreen.** Wire the eight signal pins, then VCC, LED and GND.

Check each wire against the pin table before powering up. Most problems are a wire one pin off, or a missing GND.
