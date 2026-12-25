"""Runs the PromptPro plugin inside Terminator's own code, for tests/e2e-app/terminator.e2e.mjs.

Terminator's PluginRegistry loads the plugin from ~/.config/terminator/plugins, enabled in
~/.config/terminator/config. Text is written into a real Terminator terminal and selected, and the
right-click menu items are built the way Terminator's popup menu builds them. Prints one JSON object.
Usage: terminator_harness.py SAVED_TEXT SECRET_TEXT
"""
import json
import sys
import time

import gi
gi.require_version('Gtk', '3.0')
gi.require_version('Vte', '2.91')
from gi.repository import Gtk  # noqa: E402
from terminatorlib.plugin import PluginRegistry  # noqa: E402
from terminatorlib.terminal import Terminal  # noqa: E402


def settle():
    while Gtk.events_pending():
        Gtk.main_iteration()


def wait(done, seconds=5):
    """Runs the GTK loop until done() is true or the time is up; VTE takes in fed text in the loop."""
    end = time.monotonic() + seconds
    while not done() and time.monotonic() < end:
        settle()
        time.sleep(0.02)
    return done()


registry = PluginRegistry()
registry.load_plugins()
module = sys.modules['promptpro']
messages = []
module.notify = messages.append  # what the notification would say; no notification service runs here
plugins = [p for p in registry.get_plugins_by_capability('terminal_menu') if type(p).__name__ == 'PromptProSaveSelection']


def choose(text):
    """Selects text in a new terminal (none: no selection) and chooses the item if the menu has it."""
    terminal = Terminal()
    window = Gtk.Window()
    window.add(terminal)
    window.show_all()
    settle()
    if text is not None:
        terminal.vte.feed(text.encode())
        wait(lambda: terminal.vte.get_cursor_position()[0] > 0)
        terminal.vte.select_all()
        wait(terminal.vte.get_has_selection)
    selected = terminal.vte.get_has_selection()
    items = []
    for p in plugins:
        p.callback(items, None, terminal)
    labels = [i.get_label() for i in items]
    before = len(messages)
    if items:
        items[0].activate()
        settle()
    window.destroy()
    return {'selected': selected, 'items': labels, 'message': messages[before] if len(messages) > before else None}


saved_text, secret_text = sys.argv[1:3]
print(json.dumps({
    'available': 'PromptProSaveSelection' in registry.available_plugins,
    'enabled': len(plugins),
    'saved': choose(f'  {saved_text}  '),
    'secret': choose(secret_text),
    'none': choose(None),
}))
