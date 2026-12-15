# Tutoro

A Preply-style tutoring marketplace with **1-on-1 lessons and group classes**. Zero dependencies, Node 18+.

- Students: find tutors (subject, language, price, rating), 25-min trial + 50-min lessons from the tutor's free times (shown in your own time zone), join group classes (single session or whole weekly series), video room (Jitsi Meet), messages, reviews, wallet.
- Tutors: profile, subjects, prices, intro video, weekly hours (drag grid), earnings, create group classes (seats, price per seat, repeat weekly).
- Cancel 1-on-1 or leave a class more than 12 h before for a refund. Tutor cancelling a class refunds everyone.
- Payments are in **demo mode** (credits added without a card) until a payment provider is connected.

## Run
```
node server.js        # PORT=3000, DATA_DIR=./data
SEED_DEMO=1 node server.js   # adds clearly-labelled demo tutors + classes
```
Env: `PORT`, `DATA_DIR`, `PLATFORM_FEE` (default 0.15), `SEED_DEMO`.
