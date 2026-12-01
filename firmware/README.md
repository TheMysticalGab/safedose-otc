# SafeDose Box Firmware

Arduino firmware for the ESP32 inside the SafeDose box. It connects to the same Firebase project as the mobile app.

## One-time setup

1. **Install ESP32 support in the Arduino IDE.**
   - Open **Arduino IDE → Settings**. Under **Additional boards manager URLs**, add:
     `https://espressif.github.io/arduino-esp32/package_esp32_index.json`
   - Open **Boards Manager** (left sidebar), search **esp32**, and install **esp32 by Espressif Systems**.
2. **Install the libraries.** In **Library Manager**, install **ArduinoJson** (Benoit Blanchon), **ESP32Servo** (Kevin Harrington) and **Adafruit ILI9341** (Adafruit; accept its extra libraries when asked).
3. **Add your Wi-Fi.** In `safedose_firmware/`, copy `secrets.example.h` to `secrets.h` and fill in your Wi-Fi name and password. The ESP32 only works with **2.4 GHz** networks. `secrets.h` is ignored by git, so your password never gets committed.

## Uploading

1. Open `safedose_firmware/safedose_firmware.ino` in the Arduino IDE.
2. Plug in the ESP32 with a USB **data** cable. Some cables only charge.
3. Choose **Tools → Board → esp32 → ESP32 Dev Module**, and the port under **Tools → Port**. It's usually named `cu.usbserial-…` or `cu.SLAB_USBtoUART`.
4. Click **Upload**. If it stops at `Connecting....`, hold the board's **BOOT** button until the upload starts.
5. Open **Tools → Serial Monitor** and set it to **115200 baud**.

If no port appears, the board needs a USB driver. Look at the small chip next to the USB connector:
- **CP2102:** install the Silicon Labs CP210x driver.
- **CH340:** install the WCH CH34x driver.

## Step 1: link the board to the app

With just the ESP32 plugged in:

1. The LED **blinks fast** while the board joins Wi-Fi and signs in to Firebase.
2. The LED **blinks slowly**, and the Serial Monitor shows a **6-digit pairing code**.
3. In the app, tap **Link a box** and enter the code.
4. The LED turns **solid on**, and the Serial Monitor says **"Connected to the app!"**. Within a few seconds the app shows the box as **Locked** (online).
5. Test the other direction: tap **Emergency unlock** in the app. Within about 5 seconds the LED flickers, and the app's activity log shows the unlock.

The board keeps its identity after a restart, so it stays linked. To start over as a new box, type `r` in the Serial Monitor. Type `s` to see the board's status.

## Files

| File | What it does |
|---|---|
| `safedose_firmware.ino` | Main program: Wi-Fi, pairing, status reports, requests from the app |
| `cloud.h`, `cloud.cpp` | Firebase sign-in and Firestore reads and writes over HTTPS |
| `config.h` | Firebase project, pins and timing |
| `secrets.h` | Your Wi-Fi name and password (not in git) |
| `google_roots.h` | Certificates used to check the connection really goes to Google |
| `display.h`, `display.cpp` | The screen: pairing code, lock state, next dose and bottle |
| `access_policy.h`, `access_policy.cpp` | The dosing rule check, the same as the app's |

Wiring for the later steps is in [docs/design/wiring.md](../docs/design/wiring.md).
