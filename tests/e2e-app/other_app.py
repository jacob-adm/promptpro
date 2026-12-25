"""Another app with one text field: other_app.py FILE. FILE always holds the field's text."""
import sys
import gi
gi.require_version('Gtk', '3.0')
from gi.repository import Gtk

field = Gtk.Entry()
field.connect('changed', lambda f: open(sys.argv[1], 'w').write(f.get_text()))
window = Gtk.Window(title='Other app')
window.add(field)
window.show_all()
Gtk.main()
