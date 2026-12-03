"""Command line tasks for the person running OMIS.

Create the platform Super Admin (docs/ISSUES.md #23), once per installation:

    python -m app.cli create-super-admin --email admin@example.org --name "OMIS Admin"

In Docker:  docker compose exec api python -m app.cli create-super-admin --email ...

The password is asked for twice and never stored in git or in the shell history.
"""

import argparse
import getpass
import sys

from pydantic import EmailStr, TypeAdapter, ValidationError
from sqlalchemy.orm import Session

from app.core.enums import UserRole, UserStatus
from app.core.security import hash_password, validate_password_policy
from app.repositories.user_repository import UserRepository


class CliError(Exception):
    """A problem to show to the person running the command."""


def create_super_admin(db: Session, *, email: str, name: str, password: str) -> None:
    """The Super Admin belongs to no organization (orgId null) and is ACTIVE."""
    if not name.strip():
        raise CliError("Enter a name.")
    try:
        TypeAdapter(EmailStr).validate_python(email)
    except ValidationError as exc:
        raise CliError("Enter a valid e-mail address.") from exc
    errors = validate_password_policy(password)
    if errors:
        raise CliError(" ".join(errors))
    users = UserRepository(db)
    if users.get_by_email(email):
        raise CliError("An account with this e-mail address already exists.")
    users.create(
        org_id=None,
        name=name.strip(),
        email=email,
        role=UserRole.SUPER_ADMIN,
        status=UserStatus.ACTIVE,
        password_hash=hash_password(password),
    )
    db.commit()


def _ask_password() -> str:
    first = getpass.getpass("Password: ")
    if getpass.getpass("Password again: ") != first:
        raise CliError("The passwords do not match.")
    return first


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli", description="OMIS tasks")
    commands = parser.add_subparsers(dest="command", required=True)
    create = commands.add_parser("create-super-admin", help="Create the platform Super Admin")
    create.add_argument("--email", required=True)
    create.add_argument("--name", default="OMIS Administrator")
    args = parser.parse_args(argv)

    from app.core.database import SessionLocal  # connects only when a command runs

    try:
        password = _ask_password()
        with SessionLocal() as db:
            create_super_admin(db, email=args.email, name=args.name, password=password)
    except CliError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    print(f"Super Admin {args.email} created. Sign in with this e-mail address.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
