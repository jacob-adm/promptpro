"""Presses a button in an open native dialog of the app, found through AT-SPI.

Usage: python3 press.py <button label> [path]   (exit 0 pressed, 1 no such dialog/button within 15 s)
With a path, a Save dialog gets it typed into its name field; an Open dialog opens it from its list.
Only dialogs and alerts are searched, never the webview, so this is quick and exact.
"""
import os
import sys
import time

import gi

gi.require_version('Atspi', '2.0')
from gi.repository import Atspi  # noqa: E402

DIALOGS = {Atspi.Role.DIALOG, Atspi.Role.ALERT, Atspi.Role.FILE_CHOOSER}


def find_button(node, label, depth=0):
    if depth > 12:
        return None
    try:
        name = (node.get_name() or '').replace('_', '').strip().lower()
        if node.get_role() == Atspi.Role.PUSH_BUTTON and name == label:
            return node
        for i in range(node.get_child_count()):
            hit = find_button(node.get_child_at_index(i), label, depth + 1)
            if hit:
                return hit
    except Exception:
        return None
    return None


def find_entry(node, depth=0):
    """The first visible editable text field (the file name, or the typed location)."""
    if depth > 14:
        return None
    try:
        states = node.get_state_set()
        if node.get_role() == Atspi.Role.TEXT and states.contains(Atspi.StateType.EDITABLE) and states.contains(Atspi.StateType.SHOWING):
            return node
        for i in range(node.get_child_count()):
            hit = find_entry(node.get_child_at_index(i), depth + 1)
            if hit:
                return hit
    except Exception:
        return None
    return None


def dump(node, depth=0):
    """Prints the dialog's accessibility tree to stderr, to see why a field was not found."""
    if depth > 14:
        return
    try:
        states = [s.value_nick for s in node.get_state_set().get_states()]
        print(f'  {"  " * depth}{node.get_role_name()} {node.get_name()!r} {states}', file=sys.stderr)
        for i in range(node.get_child_count()):
            dump(node.get_child_at_index(i), depth + 1)
    except Exception as e:
        print(f'  {"  " * depth}? {e}', file=sys.stderr)


def find_cell(node, name, depth=0):
    """The file list row showing `name`."""
    if depth > 16:
        return None
    try:
        if node.get_role() == Atspi.Role.TABLE_CELL and (node.get_name() or '') == name:
            return node
        for i in range(node.get_child_count()):
            hit = find_cell(node.get_child_at_index(i), name, depth + 1)
            if hit:
                return hit
    except Exception:
        return None
    return None


def enter_path(window, path):
    """Types the path into a Save dialog's name field, or opens it from an Open dialog's list.

    Returns 'typed' or 'selected' (then press the button), or None.
    Keystrokes do not reach dialogs under Xvfb, so an Open dialog is answered from its
    Recent list, where the earlier Save put the file: its row is selected.
    """
    entry = find_entry(window)
    if entry:
        entry.get_editable_text_iface().set_text_contents(path)
        time.sleep(0.3)
        return 'typed'
    for _ in range(25):
        cell = find_cell(window, os.path.basename(path))
        if cell:  # focusing a row selects it; the caller then presses Open
            cell.get_component_iface().grab_focus()
            return 'selected'
        time.sleep(0.2)
    return None


def main(label, path=None):
    label = label.lower()
    deadline = time.time() + 15
    while time.time() < deadline:
        desktop = Atspi.get_desktop(0)
        for a in range(desktop.get_child_count()):
            app = desktop.get_child_at_index(a)
            for w in range(app.get_child_count() if app else 0):
                window = app.get_child_at_index(w)
                if window and window.get_role() in DIALOGS:
                    button = find_button(window, label)
                    if button and path:
                        done = enter_path(window, path)
                        if done == 'selected':  # Open turns sensitive once a file is selected
                            for _ in range(25):
                                if button.get_state_set().contains(Atspi.StateType.SENSITIVE):
                                    break
                                time.sleep(0.2)
                            else:
                                print(f'press.py: "{label}" stayed disabled after selecting the file', file=sys.stderr)
                                return 1
                        if not done:
                            print(f'press.py: cannot enter {path} in "{window.get_name()}"', file=sys.stderr)
                            dump(window)
                            return 1
                    if button:
                        button.get_action_iface().do_action(0)
                        return 0
        time.sleep(0.2)
    print(f'press.py: no dialog with a "{label}" button', file=sys.stderr)
    desktop = Atspi.get_desktop(0)
    for a in range(desktop.get_child_count()):
        app = desktop.get_child_at_index(a)
        for w in range(app.get_child_count() if app else 0):
            window = app.get_child_at_index(w)
            if window and window.get_role() in DIALOGS:
                dump(window)
    return 1


if __name__ == '__main__':
    sys.exit(main(*sys.argv[1:3]))
