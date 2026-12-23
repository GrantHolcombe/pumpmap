"""Sign someone out on every device, for example after they lose a phone.

    python -m app.sign_out someone@example.com

Every sign-in token issued before now stops working, and the devices' rest alerts are dropped.
They can sign in again straight away. Entries waiting to sync on a phone stay there until that
account signs in on it again.

Passkeys are not removed: a lost phone's passkey can still sign in for whoever can unlock that
phone, so the person should also remove it in Settings > Passkeys.

Runs against DATABASE_URL (backend/.env), like the catalog sync.
"""

import sys

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth import normalize, sign_out_everywhere
from app.db import get_engine
from app.models import User, WebauthnCredential


def main(argv: list[str]) -> int:
    if len(argv) != 1 or argv[0].startswith("-"):
        print(__doc__)
        return 2
    email = normalize(argv[0])
    with Session(get_engine()) as db:
        user = db.scalar(select(User).where(User.email == email))
        if user is None:
            print(f"No account for {email}.")
            return 1
        sign_out_everywhere(db, user)
        print(f"{email}: signed out on every device.")
        passkeys = db.scalar(select(func.count()).where(WebauthnCredential.user_id == user.id))
        if passkeys:
            print(
                f"They still have {passkeys} passkey{'s' if passkeys > 1 else ''}. If a device was "
                "lost, ask them to remove its passkey in Settings > Passkeys."
            )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
