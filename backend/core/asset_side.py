"""Lato predefinito IT Asset / Device (spec 2026-11-23).

L'utente può avere un lato suo; se è «Come il gruppo» valgono i suoi gruppi: se quelli
che ne indicano uno sono concordi vale quello, altrimenti (discordi o nessuno) IT Asset.
"""
from __future__ import annotations

ASSET_SIDES = ("inventory", "device")
DEFAULT_SIDE = "inventory"


def resolve_default_asset_side(user) -> str:
    from core.models import GroupProfile, UserProfile

    own = UserProfile.objects.filter(user=user).values_list("default_asset_side", flat=True).first() or ""
    if own in ASSET_SIDES:
        return own
    sides = set(
        GroupProfile.objects.filter(group__user=user, default_asset_side__in=ASSET_SIDES)
        .values_list("default_asset_side", flat=True)
    )
    return sides.pop() if len(sides) == 1 else DEFAULT_SIDE
