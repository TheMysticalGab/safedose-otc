# An Intelligent Mechanical Lockout System for OTC Nasal Spray

**Project Name:** SafeDose OTC  
**Project Type:** Biomedical Engineering / Embedded Systems  
**Developer:** Gabriella Alexis  
**Purpose:** Science Fair Engineering Project

## 1. Project Overview

This project aims to design and develop an intelligent electromechanical medication box that helps reduce accidental misuse of over-the-counter (OTC) nasal sprays.

Certain OTC nasal decongestant sprays, such as those containing oxymetazoline, can cause rebound congestion (rhinitis medicamentosa) when used longer than directed.

OTC medication labels often contain important dosage restrictions in small, information-dense Drug Facts panels. Users may overlook instructions about dosing frequency and maximum treatment duration.

This project investigates whether a smart medication-access system can interpret official drug-label information and enforce verified medication-specific access rules through a physical locking mechanism.

## 2. Proposed Solution

The system combines a mobile application, the DailyMed API, and an ESP32-controlled medication box.

### How It Works

1. A parent scans the nasal spray barcode using the mobile application.
2. The application identifies the medication and retrieves its official labeling from DailyMed.
3. The system extracts relevant restrictions, including dosing intervals, maximum daily frequency, and treatment duration.
4. The parent verifies the medication information and configures the permitted access schedule.
5. The nasal spray is placed inside the electronically controlled box.
6. A child presses a button to request medication access.
7. The system checks the request against the verified access policy.
8. If access is authorized, the ESP32 operates a servo motor to unlock the box.
9. A sensor monitors whether the nasal spray bottle has been returned.
10. If the bottle is not returned within the configured period, the system sends an alert to the parent.
11. Unauthorized box openings are detected and recorded.

## 3. Technology Stack

### Mobile Application

| Technology | Purpose |
|---|---|
| React Native | Cross-platform mobile application |
| Expo | Development and testing |
| TypeScript | Application programming language |
| Expo Camera | Barcode scanning |
| DailyMed REST API | Official medication-label information |
| Expo Notifications | Mobile notifications |

### Backend

| Technology | Purpose |
|---|---|
| Firebase Cloud Functions | Server-side application logic |
| Cloud Firestore | Medication profiles, schedules, and device events |
| Firebase Authentication | Parent authentication |
| Firebase Cloud Messaging | Notification delivery infrastructure |

### Hardware and Firmware

| Component | Purpose |
|---|---|
| ESP-WROOM-32 | Main microcontroller with Wi-Fi and Bluetooth |
| Arduino C++ | ESP32 firmware |
| MG90S 180° servo | Mechanical lock control |
| Ultrasonic sensor | Initial bottle-presence detection |
| HX711 + load cell | Alternative bottle-presence detection |
| Magnetic reed switch | Lid open/closed detection |
| Micro limit switch | Lock-position monitoring |
| TFT touchscreen | Device information and status |
| Push button | Medication access requests |
| External power supply | Power for electronics and actuators |

## 4. System Architecture

```text
              MOBILE APPLICATION
          React Native + Expo
                     |
                     v
              DailyMed API
                     |
                     v
         Medication Rule Engine
                     |
                     v
       Parent Verification / Approval
                     |
                     v
              Firebase Backend
                     |
                  Wi-Fi
                     |
                     v
             ESP32 Controller
                     |
          +----------+----------+
          |          |          |
          v          v          v
      Servo Lock   Sensors    Display
          |          |
          v          v
     Access Control  Bottle Detection
                     |
                     v
              Parent Alerts
```

## 5. Planned Features

### Medication Identification
- Scan OTC nasal spray barcodes.
- Retrieve matching drug-label information.
- Display dosing directions and warnings.
- Require verification when product identification is uncertain.

### Intelligent Access Control
- Evaluate requests against verified medication restrictions.
- Track previous authorized access events.
- Enforce configured frequency and treatment-duration restrictions.
- Provide parent-controlled authorization and emergency access.

### Medication Return Monitoring
- Detect when the nasal spray is removed.
- Monitor whether it is returned.
- Generate an overdue-return notification.

### Security Monitoring
- Detect unexpected lid openings.
- Record access attempts and sensor events.
- Notify parents of potential unauthorized access.

## 6. Engineering Research

### Research Question

Can a medication-label-driven electromechanical lockout system improve simulated compliance with OTC nasal spray dosing-frequency and treatment-duration restrictions compared with a conventional timed lockbox?

### Proposed Experiments

**Experiment 1: Medication Rule Interpretation**

Measure how accurately medication restrictions are identified from DailyMed labels.

**Experiment 2: Access-Control Accuracy**

Measure how reliably the system approves permitted requests and denies prohibited requests.

**Experiment 3: Medication Detection**

Compare an ultrasonic sensor with a load-cell sensor for detecting nasal spray removal and return.

**Experiment 4: Mechanical Reliability**

Evaluate repeated locking and unlocking operations.

**Experiment 5: Parent Alert Reliability**

Measure notification success and delivery time for overdue returns and unauthorized openings.

## 7. Repository Structure

```text
safedose-otc/
├── mobile-app/       # React Native application
├── firmware/         # ESP32 Arduino code
├── backend/          # Firebase Cloud Functions
├── shared/           # Medication rule definitions
├── docs/
│   ├── design/       # Engineering sketches and architecture
│   ├── experiments/  # Experimental procedures and results
│   └── journal/      # Engineering development journal
├── README.md
└── .gitignore
```

Directories will be created as development progresses.

## 8. Development Status

**Current Phase:** Research, component selection, design, and initial prototyping.

Planned milestones:

- [ ] Create mobile application
- [ ] Implement barcode scanning
- [ ] Integrate DailyMed API
- [ ] Develop and validate medication rule engine
- [ ] Program ESP32
- [ ] Build electromechanical locking mechanism
- [ ] Implement bottle-presence detection
- [ ] Integrate parent notifications
- [ ] Conduct controlled experiments
- [ ] Analyze results and document engineering revisions

## 9. Safety and Limitations

This project is an experimental engineering prototype.

- Testing will use empty bottles or simulated medication.
- DailyMed provides product labeling, not individualized medical prescriptions.
- Medication access does not prove that a dose was administered.
- Bottle-return detection does not measure the amount of medication used.
- Medication rules must be verified by a responsible adult.
- The system requires a caregiver-accessible emergency override.
- The prototype is not a certified medical device and must not be relied upon for real medication safety.

## 10. References

- [DailyMed — U.S. National Library of Medicine](https://dailymed.nlm.nih.gov/dailymed/)
- [DailyMed API](https://dailymed.nlm.nih.gov/dailymed/app-support-web-services.cfm)
- [Expo Documentation](https://docs.expo.dev/)
- [React Native Documentation](https://reactnative.dev/)
- [ESP32 Documentation](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/)
