"""Entry point for the frozen core (PyInstaller): the app ships this as its sidecar."""
from sightgeist_core.server import main

if __name__ == "__main__":
    main()
