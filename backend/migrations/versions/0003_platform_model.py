"""Platform model: organizations join by request; the Super Admin owns the platform.

docs/ISSUES.md #23.
- organizations: status (PENDING, ACTIVE, SUSPENDED, REJECTED), contact name and
  e-mail, message, decided_at, rejection_reason. Existing organizations become
  ACTIVE, with their earliest user as the contact.
- Existing Super Admin accounts inside an organization become CEO accounts
  (decision of 2 December 2026); the platform Super Admin is created with
  `python -m app.cli create-super-admin`.
- users.organization_id may be null, only for the Super Admin (check constraint).
- auth_tokens.organization_id may be null (the Super Admin's tokens); user_id gets
  its own foreign key, because the (user_id, organization_id) key is not checked
  when organization_id is null.
- audit_events.organization_id may be null (the Super Admin's own events); the actor
  key becomes actor_id -> users.id, because the Super Admin acts on organizations
  they do not belong to.

Revision ID: 0003_platform_model
Revises: 0002_notification_type_names
Create Date: 2026-12-02 00:00:00+00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003_platform_model"
down_revision: str | Sequence[str] | None = "0002_notification_type_names"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

organization_status_enum = postgresql.ENUM(
    "PENDING", "ACTIVE", "SUSPENDED", "REJECTED", name="organization_status", create_type=False
)


def upgrade() -> None:
    # 1. Organizations: request columns. Existing organizations are ACTIVE and take
    #    their earliest user as the contact.
    organization_status_enum.create(op.get_bind(), checkfirst=True)
    op.add_column(
        "organizations",
        sa.Column("status", organization_status_enum, nullable=False, server_default="ACTIVE"),
    )
    op.alter_column("organizations", "status", server_default="PENDING")
    op.add_column("organizations", sa.Column("contact_name", sa.String(120), nullable=True))
    op.add_column("organizations", sa.Column("contact_email", sa.String(254), nullable=True))
    op.add_column("organizations", sa.Column("message", sa.Text(), nullable=True))
    op.add_column(
        "organizations", sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("organizations", sa.Column("rejection_reason", sa.Text(), nullable=True))
    first_user = "FROM users u WHERE u.organization_id = o.id ORDER BY u.created_at, u.id LIMIT 1"
    op.execute(
        f"""
        UPDATE organizations o
        SET contact_name = COALESCE((SELECT u.name {first_user}), ''),
            contact_email = COALESCE((SELECT u.email {first_user}), ''),
            decided_at = o.created_at
        """
    )
    op.alter_column("organizations", "contact_name", nullable=False)
    op.alter_column("organizations", "contact_email", nullable=False)

    # 2. A Super Admin inside an organization becomes that organization's CEO.
    op.execute("UPDATE users SET role = 'CEO' WHERE role = 'SUPER_ADMIN'")

    # 3. Users: no organization only for the platform Super Admin.
    op.alter_column("users", "organization_id", nullable=True)
    op.create_check_constraint(
        "ck_users_super_admin_has_no_organization",
        "users",
        "(role = 'SUPER_ADMIN') = (organization_id IS NULL)",
    )

    # 4. Tokens of the Super Admin have no organization.
    op.alter_column("auth_tokens", "organization_id", nullable=True)
    op.create_foreign_key(
        "fk_auth_tokens_user_id_users",
        "auth_tokens",
        "users",
        ["user_id"],
        ["id"],
        ondelete="CASCADE",
    )

    # 5. Audit events: the platform's own events have no organization, and the
    #    actor may come from outside the event's organization.
    op.alter_column("audit_events", "organization_id", nullable=True)
    op.drop_constraint("fk_audit_events_actor_org", "audit_events", type_="foreignkey")
    op.create_foreign_key(
        "fk_audit_events_actor_id_users",
        "audit_events",
        "users",
        ["actor_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index("ix_audit_events_created_desc", "audit_events", [sa.text("created_at DESC")])


def downgrade() -> None:
    # The old schema has no place for the platform Super Admin or its events.
    op.execute(
        """
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM users WHERE organization_id IS NULL) THEN
                RAISE EXCEPTION 'Remove the platform Super Admin before downgrading.';
            END IF;
        END $$
        """
    )
    op.execute("DELETE FROM audit_events WHERE organization_id IS NULL")
    op.drop_index("ix_audit_events_created_desc", table_name="audit_events")
    op.drop_constraint("fk_audit_events_actor_id_users", "audit_events", type_="foreignkey")
    # Platform events name a Super Admin who is not in the event's organization.
    op.execute(
        """
        UPDATE audit_events a SET actor_id = NULL
        WHERE actor_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM users u WHERE u.id = a.actor_id AND u.organization_id = a.organization_id
        )
        """
    )
    op.create_foreign_key(
        "fk_audit_events_actor_org",
        "audit_events",
        "users",
        ["actor_id", "organization_id"],
        ["id", "organization_id"],
        ondelete="SET NULL",
    )
    op.alter_column("audit_events", "organization_id", nullable=False)

    op.drop_constraint("fk_auth_tokens_user_id_users", "auth_tokens", type_="foreignkey")
    op.alter_column("auth_tokens", "organization_id", nullable=False)

    op.drop_constraint("ck_users_super_admin_has_no_organization", "users", type_="check")
    op.alter_column("users", "organization_id", nullable=False)

    # Requests that never became organizations have no place in the old schema.
    op.execute("DELETE FROM organizations WHERE status IN ('PENDING', 'REJECTED')")
    for column in (
        "rejection_reason",
        "decided_at",
        "message",
        "contact_email",
        "contact_name",
        "status",
    ):
        op.drop_column("organizations", column)
    organization_status_enum.drop(op.get_bind(), checkfirst=True)
