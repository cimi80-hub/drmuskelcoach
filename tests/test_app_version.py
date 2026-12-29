"""Neuerungen für Android: iPhone-Zeilen fallen weg, Text bleibt sonst gleich. Aufruf: python3 tests/test_app_version.py"""
import os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'tools'))
from app_version import fuer_web, nummer


class T(unittest.TestCase):
    def test_nur_passende_zeilen(self):
        t = fuer_web('1.6', 'Version 1.6 – Widgets, neue Übungen\n• Widget: neu\n• 20 Übungen: mit Video\nWidgets brauchen iOS 17.', 'de')
        self.assertEqual(t, 'Version 1.6 – Neue Übungen\n• 20 Übungen: mit Video')

    def test_ersatztext(self):
        for text in ('', None, 'Version 1.6 – Apple Watch\n• Puls auf der Uhr', 'Fehler behoben'):
            self.assertEqual(fuer_web('1.6', text, 'de'), 'Version 1.6 – Neue Funktionen und Verbesserungen\n• Verbesserungen und Fehlerbehebungen')

    def test_reihenfolge(self):
        self.assertTrue(nummer('1.10') > nummer('1.9.9') > nummer('1.9'))


unittest.main()
