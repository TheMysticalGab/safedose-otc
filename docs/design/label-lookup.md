# How the Drug Label Lookup Works

The mobile app turns a medicine's barcode into its official drug label. This page shows each step, from the scan to the label.

## Overview

```mermaid
flowchart TD
    Start([Parent scans the barcode<br/>or types the number]) --> Normalize

    Normalize["Clean up the barcode<br/>UPC-A, UPC-E or EAN-13<br/>→ 13-digit form"] --> OpenFDA

    OpenFDA{{"openFDA<br/>Look up the exact barcode"}}
    OpenFDA -- Found --> SetId
    OpenFDA -- Not found --> HasNdc

    HasNdc{"Does the barcode<br/>start with 3?"}
    HasNdc -- Yes --> NDC["Read the 10-digit NDC from the barcode<br/>and try all 3 hyphen patterns:<br/>5-3-2 · 5-4-1 · 4-4-2"]
    HasNdc -- No --> Search

    NDC --> DailyMedNdc{{"DailyMed<br/>Look up each NDC"}}
    DailyMedNdc -- Found --> SetId
    DailyMedNdc -- Not found --> Search

    Search["Search by name screen<br/>Parent types the brand<br/>or active ingredient"] --> DailyMedName{{"DailyMed<br/>Search by name"}}
    DailyMedName --> Pick["Parent picks the product<br/>that matches the box"]
    Pick --> SetId

    SetId(["DailyMed set ID<br/>identifies one label"]) --> Download{{"DailyMed<br/>Download the label"}}
    Download --> Screen([Results screen<br/>shows the official label])

    classDef api fill:#E3F2F3,stroke:#0E6E78,color:#16202A
    classDef parent fill:#FFF4DD,stroke:#8A4B00,color:#16202A
    class OpenFDA,DailyMedNdc,DailyMedName,Download api
    class Start,Search,Pick,Screen parent
```

**Key:** teal boxes are requests to an online database. Yellow boxes are steps the parent does.

## Why there are three ways to find a label

| Method | When it works | Why it's needed |
|---|---|---|
| **1. Exact barcode (openFDA)** | The label's barcode is listed in the FDA's openFDA data | Many big brands' barcodes don't contain the NDC. For example, Sudafed's barcode is `300450528018`, but its NDC is `50580-787-01`. |
| **2. NDC in the barcode (DailyMed)** | The barcode starts with `3` and the next 10 digits are the NDC | Store brands often use this kind of barcode even when they're missing from openFDA. |
| **3. Search by name (DailyMed)** | Always | Only about a third of OTC labels (16,074 of 49,323) have barcode data in openFDA. Searching by name covers the rest. |

Whichever way the product is found, the label itself always comes from **DailyMed**, the U.S. National Library of Medicine's database of official drug labels.

## Where this is in the code

| Step | File |
|---|---|
| Cleaning up the barcode, NDC patterns | [`mobile-app/src/lib/barcode.ts`](../../mobile-app/src/lib/barcode.ts) |
| openFDA and DailyMed requests, search by name | [`mobile-app/src/lib/dailymed.ts`](../../mobile-app/src/lib/dailymed.ts) |
