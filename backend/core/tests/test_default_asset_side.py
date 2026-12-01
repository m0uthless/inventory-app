"""Lato predefinito IT Asset / Device per utente e gruppo (spec 2026-11-23)."""
from __future__ import annotations

import uuid

import pytest
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from rest_framework.test import APIClient

from core.asset_side import resolve_default_asset_side
from core.models import GroupProfile, UserProfile
from core.testing import make_archie_user

pytestmark = pytest.mark.django_db


def _uid():
    return uuid.uuid4().hex[:6]


def _group(side=""):
    g = Group.objects.create(name=f"G_{_uid()}")
    if side is not None:
        GroupProfile.objects.create(group=g, default_asset_side=side)
    return g


def _user(side="", groups=(), profile=True):
    u = make_archie_user(username=f"u_{_uid()}", password="pw")
    if profile:
        p, _ = UserProfile.objects.get_or_create(user=u)
        p.default_asset_side = side
        p.save()
    else:
        UserProfile.objects.filter(user=u).delete()
    u.groups.add(*groups)
    return get_user_model().objects.get(pk=u.pk)


def _client(user):
    c = APIClient()
    c.force_authenticate(user=user)
    return c


def test_user_setting_wins():
    assert resolve_default_asset_side(_user("device", [_group("inventory")])) == "device"


def test_groups_agree():
    assert resolve_default_asset_side(_user("", [_group("device"), _group("")])) == "device"
    assert resolve_default_asset_side(_user("", [_group("device"), _group(None)])) == "device"


def test_groups_disagree_or_none():
    assert resolve_default_asset_side(_user("", [_group("device"), _group("inventory")])) == "inventory"
    assert resolve_default_asset_side(_user("")) == "inventory"


def test_me_reports_side():
    u = _user("device")
    assert _client(u).get("/api/me/").data["default_asset_side"] == "device"
    nop = _user(groups=[_group("device")], profile=False)
    r = _client(nop).get("/api/me/")
    assert r.status_code == 200 and r.data["default_asset_side"] == "device"


def test_admin_write_user_and_group():
    admin = get_user_model().objects.create_superuser(username=f"adm_{_uid()}", email="a@example.com", password="pw")
    c = _client(admin)
    u, g = _user(""), _group(None)
    r = c.patch(f"/api/admin-users/{u.id}/", {"profile": {"default_asset_side": "device"}}, format="json")
    assert r.status_code == 200, r.data
    assert UserProfile.objects.get(user=u).default_asset_side == "device"
    assert r.data["profile"]["default_asset_side"] == "device"
    r = c.patch(f"/api/admin-groups/{g.id}/", {"default_asset_side": "device"}, format="json")
    assert r.status_code == 200, r.data
    assert c.get(f"/api/admin-groups/{g.id}/").data["default_asset_side"] == "device"
    assert c.patch(f"/api/admin-users/{u.id}/", {"profile": {"default_asset_side": "dev"}}, format="json").status_code == 400
    assert c.patch(f"/api/admin-groups/{g.id}/", {"default_asset_side": "dev"}, format="json").status_code == 400
    r = c.post("/api/admin-groups/", {"name": f"Nuovo_{_uid()}", "default_asset_side": "device"}, format="json")
    assert r.status_code == 201, r.data
    assert GroupProfile.objects.get(group_id=r.data["id"]).default_asset_side == "device"


def test_group_patch_returns_new_side_when_profile_exists():
    admin = get_user_model().objects.create_superuser(username=f"adm_{_uid()}", email="a@example.com", password="pw")
    g = _group("inventory")
    r = _client(admin).patch(f"/api/admin-groups/{g.id}/", {"default_asset_side": "device"}, format="json")
    assert r.status_code == 200
    assert r.data["default_asset_side"] == "device"
