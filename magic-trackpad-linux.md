# Apple Magic Trackpad on Linux

What worked (and what didn't) to make a Magic Trackpad feel close to macOS on a Linux desktop.
A starting point, not a recipe: new kernels, libinput, GNOME or another distro can change any
of this. On a fresh install, try the stock behaviour first and apply a fix only for a symptom
you actually see.

Tested Dec 2026: Magic Trackpad USB-C (2024, `05ac:0324`) wired over USB, Fedora 42, GNOME 48.7
on Wayland, kernel 6.19, libinput 1.29.1, Wayland Scroll Factor 1.0.4. Two 4K monitors at 125%.

## Summary

| Problem | Fix | Status |
|---|---|---|
| Scroll too fast | Wayland Scroll Factor (`wsf`), vertical 0.28, horizontal 0.20 | ✅ |
| Click-and-drag freezes the cursor | libinput quirk: `AttrPalmPressureThreshold=1000` | ✅ |
| Pinch zoom too small | `wsf` pinch 1.4 | ✅ |
| Slight delay at start of pinch | None found | ⚠️ live with it |
| Scroll too fast, via udev hwdb resolution override | Slowed the pointer, not scrolling | ❌ |
| Click-drag, via thumb/palm *size* thresholds | No effect | ❌ |

## Hardware support

The kernel driver `hid-magicmouse` handles all models. The USB-C model needs kernel 6.13+, or a
stable kernel with the backport (6.12.5+, 6.6.66+, 6.1.120+); older kernels don't bind the
driver, so scroll and right-click fail. Wired, it showed up as two touchpad nodes, of which
only one sent events.

## Scroll speed: Wayland Scroll Factor

GNOME has no touchpad scroll-speed setting (only pointer speed).
[Wayland Scroll Factor](https://github.com/daniel-g-carrasco/wayland-scroll-factor) adds one: its
scroll and pinch hooks activate only in `gnome-shell`. Mouse wheels and pointer speed are
untouched.

Install, if the COPR lists your Fedora release and architecture:

```bash
sudo dnf copr enable daniel-g-carrasco/wayland-scroll-factor
sudo dnf install wayland-scroll-factor
```

Otherwise (Fedora 42 had no COPR build), from source into `~/.local`:

```bash
sudo dnf install gcc git meson ninja-build pkgconf-pkg-config
git clone https://github.com/daniel-g-carrasco/wayland-scroll-factor && cd wayland-scroll-factor
meson setup build --prefix="$HOME/.local" && meson compile -C build && meson install -C build
```

Then:

```bash
wsf set --scroll-vertical 0.28 --scroll-horizontal 0.20 --pinch-zoom 1.4 --pinch-rotate 1.0
wsf enable    # then log out and back in, once
wsf status    # check "gnome-shell library mapped: yes"
```

- Value changes apply live. Only `enable`/`disable` needs a logout.
- Chromium/Electron apps (Chrome, tldraw) scroll about 2× further than GTK 4 apps at the same
  factor. Tune by feel in the app you use most.
- If login ever breaks: Ctrl+Alt+F3, log in, run `wsf disable`, log back in. If `wsf` is gone,
  delete `~/.config/environment.d/wayland-scroll-factor.conf` and reboot.
- Values were tuned at 125% display scaling. After a scaling change, retune. (Untested estimate:
  `new = old × old_scale / new_scale`.)

## Click-and-drag: palm-pressure quirk

Symptom: pressing to click freezes the cursor, so you can't drag windows or select text.

Cause: clicking pushed finger pressure to about 180–195 (about 60 when resting).
libinput's default palm-pressure threshold is 130, so the clicking finger counted as a palm
and its motion was ignored. The stock quirk for this model sets no threshold. Setting `1000`
(above the device's maximum) effectively turns off pressure-based palm detection for this
trackpad; size-based palm and thumb detection stay on.

To check first: `sudo libinput measure touchpad-pressure /dev/input/eventN` while clicking.

Add this stanza with `sudoedit /etc/libinput/local-overrides.quirks` (create `/etc/libinput` if
needed; keep any existing stanzas), then run `sudo libinput quirks validate`:

```ini
[Magic Trackpad USB-C local palm-pressure fix]
MatchVendor=0x05AC
MatchProduct=0x0324
AttrPalmPressureThreshold=1000
```

**Log out and back in after any quirk change.** GNOME loads quirk files only when it starts;
replugging is not enough. (`libinput debug-events` loads them fresh, so it can show the fix
working while GNOME doesn't.)

Also useful:

- Tap-and-drag avoids pressing at all: tap, then touch again and slide.
  `gsettings set org.gnome.desktop.peripherals.touchpad tap-and-drag-lock true` lets you lift
  and reposition a finger briefly mid-drag.
- Super + drag moves a window from anywhere inside it.

## Diagnosing next time

Needs `sudo dnf install libinput-utils`.

```bash
sudo libinput list-devices                  # find the trackpad's "Kernel:" /dev/input/eventN
sudo libinput quirks list /dev/input/eventN       # which quirks apply
sudo libinput debug-events --verbose --device /dev/input/eventN   # what libinput does and why
sudo libinput record -o drag.yml /dev/input/eventN  # raw kernel events (pressure, positions)
```

If two entries match, use the one that prints events in `debug-events` when you swipe.
Compare `record` (what the kernel sends) with `debug-events` (what libinput outputs) to tell a
driver problem from a libinput one.
