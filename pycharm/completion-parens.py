#!/usr/bin/env python3
"""Turn PyCharm's "Insert parentheses automatically when applicable" off or on.

    completion-parens.py off      completion inserts the function name only
    completion-parens.py on       back to PyCharm's default: name plus ()
    completion-parens.py status   show the current value, change nothing

The checkbox is at Settings > Editor > General > Code Completion > Popup. Quit
PyCharm first: it writes its settings back on exit, so an edit made while it runs
is lost.
"""
import glob
import os
import subprocess
import sys
import xml.etree.ElementTree as ET

COMPONENT = "EditorSettings"
OPTION = "INSERT_PARENTHESES_AUTOMATICALLY"
SETTINGS = os.environ.get(
    "JETBRAINS_SETTINGS", os.path.expanduser("~/Library/Application Support/JetBrains")
)


def main():
    action = sys.argv[1] if len(sys.argv) == 2 else ""
    if action not in ("off", "on", "status"):
        sys.exit(__doc__)

    folders = sorted(glob.glob(os.path.join(SETTINGS, "PyCharm*")))
    if not folders:
        sys.exit("No PyCharm settings folder: start PyCharm once, quit it, then run this again")
    path = os.path.join(folders[-1], "options", "editor.xml")
    root = ET.parse(path).getroot() if os.path.exists(path) else ET.Element("application")
    component = root.find(f"component[@name='{COMPONENT}']")
    option = None if component is None else component.find(f"option[@name='{OPTION}']")

    if action == "status":
        # No entry in the file means PyCharm's default, which is on.
        print("off" if option is not None and option.get("value") == "false" else "on", path)
        return

    running = subprocess.run(
        ["pgrep", "-f", "PyCharm.app/Contents/MacOS"], capture_output=True
    )
    if running.returncode == 0:
        sys.exit("Quit PyCharm first")

    if action == "off":
        if component is None:
            component = ET.SubElement(root, "component", name=COMPONENT)
        if option is None:
            option = ET.SubElement(component, "option", name=OPTION)
        option.set("value", "false")
    elif option is not None:
        component.remove(option)

    os.makedirs(os.path.dirname(path), exist_ok=True)
    ET.indent(root)
    ET.ElementTree(root).write(path, encoding="unicode")
    print(action, path)


if __name__ == "__main__":
    main()
