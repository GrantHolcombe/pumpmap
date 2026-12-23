"""Put a new VAPID private key on the clipboard without showing it.

    .venv\\Scripts\\python scripts\\new_vapid_key.py

It identifies PumpMap to the browsers' push services (rest alerts, app/push.py). Paste it into
the api stack's VapidPrivateKey, or VAPID_PRIVATE_KEY in backend/.env for dev, then press Enter
and the clipboard is cleared. Replacing it later turns everyone's alert off until their app next
opens and subscribes again. Windows only (uses clip).
"""

import base64
import subprocess

from cryptography.hazmat.primitives.asymmetric import ec


def to_clipboard(text: str) -> None:
    subprocess.run(["clip"], input=text.encode("ascii"), check=True)


number = ec.generate_private_key(ec.SECP256R1()).private_numbers().private_value
to_clipboard(base64.urlsafe_b64encode(number.to_bytes(32)).rstrip(b"=").decode())
input("A new VAPID key is on the clipboard. Paste it where it's needed, then press Enter... ")
to_clipboard(" ")
print("Clipboard cleared.")
