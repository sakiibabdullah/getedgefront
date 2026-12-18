"""The brand values in Python, the web app and the standalone backup job agree."""

from __future__ import annotations

import re
from pathlib import Path

from edgefront_core import brand
from edgefront_core.settings import Settings

REPO = Path(__file__).resolve().parents[3]


def test_same_brand_as_the_web_app() -> None:
    ts = (REPO / "apps/web/src/lib/brand.ts").read_text(encoding="utf-8")
    for name in ("BRAND_NAME", "BRAND_DOMAIN", "SUPPORT_EMAIL"):
        m = re.search(rf'export const {name} = "([^"]+)"', ts)
        assert m is not None, name
        assert getattr(brand, name) == m.group(1)


def test_same_brand_in_the_backup_job() -> None:
    py = (REPO / "services/backup/backup.py").read_text(encoding="utf-8")
    assert f'BRAND_NAME = "{brand.BRAND_NAME}"' in py


def test_user_agent_names_us_and_a_contact() -> None:
    ua = Settings(_env_file=None, contact_email="private@example.org").user_agent
    assert ua == "Soraventiq/1.0 (soraventiq.com; support@soraventiq.com)"
