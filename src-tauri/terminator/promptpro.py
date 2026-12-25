"""PromptPro: Save Selection as Prompt in Terminator's right-click menu.

PromptPro writes this file each time it starts. The item saves the selected text the way the
browser extension's right-click item does: trimmed, under the category Saved, and not at all when
`promptpro-cli inspect` finds a secret in it. Turn it on in Terminator under
Preferences > Plugins > PromptProSaveSelection.
"""
import shutil
import subprocess

from gi.repository import Gdk, Gtk
import terminatorlib.plugin as plugin

AVAILABLE = ['PromptProSaveSelection']
LABEL = 'PromptPro: Save Selection as Prompt'


def save_selection(text, cli):
    """Saves text through promptpro-cli; returns what the notification says."""
    text = (text or '').strip()
    if not text:
        return 'Selection not saved: it is empty.'
    if not cli:
        return ('Selection not saved: promptpro-cli was not found. Install the PromptPro package, '
                'or link promptpro-cli into a folder on your PATH.')
    check = subprocess.run([cli, 'inspect', '-'], input=text, capture_output=True, text=True, timeout=15)
    if check.returncode == 1:
        return 'Selection not saved: it looks like it contains a secret, such as a key or password.'
    if check.returncode != 0:
        return 'Selection not saved: ' + (check.stderr.strip() or 'promptpro-cli inspect failed')
    add = subprocess.run([cli, 'add', '-', '--category', 'Saved'], input=text, capture_output=True, text=True, timeout=15)
    if add.returncode != 0:
        return 'Selection not saved: ' + (add.stderr.strip() or 'promptpro-cli add failed')
    return 'Saved selection to PromptPro.'


def notify(message):
    """Shows a desktop notification, or a small window when no notification service answers."""
    sender = shutil.which('notify-send')
    if sender and subprocess.run([sender, '--app-name=PromptPro', 'PromptPro', message], capture_output=True).returncode == 0:
        return
    dialog = Gtk.MessageDialog(message_type=Gtk.MessageType.INFO, buttons=Gtk.ButtonsType.CLOSE,
                               text='PromptPro', secondary_text=message)
    dialog.connect('response', lambda d, _response: d.destroy())
    dialog.show()


class PromptProSaveSelection(plugin.MenuItem):
    """Adds the item to a terminal's right-click menu when the terminal has a selection."""
    capabilities = ['terminal_menu']

    def callback(self, menuitems, menu, terminal):
        if not terminal.vte.get_has_selection():
            return
        item = Gtk.MenuItem.new_with_label(LABEL)
        item.connect('activate', self.save)
        menuitems.append(item)

    def save(self, _item):
        # A terminal's selection is the primary selection, so reading it leaves the clipboard alone.
        text = Gtk.Clipboard.get(Gdk.SELECTION_PRIMARY).wait_for_text()
        try:
            message = save_selection(text, shutil.which('promptpro-cli'))
        except Exception as e:  # a missing or hung program must not take Terminator down
            message = f'Selection not saved: {e}'
        notify(message)
