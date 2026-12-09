# Stick Duo

Endless 2-player stickman brawler for Android. Two phones on the same wifi (or one phone's hotspot) fight waves of black stickmen together. No internet needed.

- 5 heroes: Brawler, Blade, Mage, Ninja, Titan. Each has a basic combo and 4 skills with cooldowns.
- Every 5th round is a boss fight: Gorilla King, Dark Warlock, Hulks, Sky Dragon, The Reaper.
- New map every round, jump pads, pickups (heal, skill reset, double damage).
- Immortal mode in the main menu.

## Install

Download `StickDuo.apk` from Releases, open it on the phone, allow installing unknown apps. Android 8 or newer.

## Play together

One phone taps **Host game**, the other taps **Join friend**. Both must be on the same wifi, or one phone turns on its hotspot and the other connects to it.

## Build

```
gradle assembleRelease      # needs Android SDK 35, JDK 17+
node test/sim.test.js       # game rules tests
```

The game is HTML canvas in `app/src/main/assets` (`sim.js` = rules, `main.js` = drawing, touch, menus). `Net.java` is the local wifi link.
