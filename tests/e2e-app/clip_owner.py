"""Owns the X clipboard with text plus extra formats, as a password manager does.

Usage: python3 clip_owner.py TEXT [FORMAT ...]
Prints "ready" once it owns the clipboard and serves it until another program takes it over
(or 120 s pass). Extra formats are served with the value "secret", as KeePassXC serves
x-kde-passwordManagerHint.
"""
import sys

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
from gi.repository import Gdk, GLib, Gtk  # noqa: E402

text = sys.argv[1].encode()
extra = sys.argv[2:]
clipboard = Gdk.Atom.intern("CLIPBOARD", False)
text_targets = ["UTF8_STRING", "text/plain;charset=utf-8", "text/plain", "STRING", "TEXT"]

owner = Gtk.Invisible()
if not Gtk.selection_owner_set(owner, clipboard, Gdk.CURRENT_TIME):
    sys.exit("could not own the clipboard")
for i, name in enumerate(text_targets + extra):
    Gtk.selection_add_target(owner, clipboard, Gdk.Atom.intern(name, False), i)


def serve(_widget, data, info, _time):
    value = text if info < len(text_targets) else b"secret"
    data.set(data.get_target(), 8, value)


owner.connect("selection-get", serve)
owner.connect("selection-clear-event", lambda *_: Gtk.main_quit())
GLib.timeout_add_seconds(120, Gtk.main_quit)
print("ready", flush=True)
Gtk.main()
