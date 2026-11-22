"""Device in Archie (spec 2026-11-21): in contesto Archie esistono solo i device
con il vendor in elenco; il Portal vede tutto e non conosce il vendor."""
from __future__ import annotations

import uuid

import pytest
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from rest_framework.test import APIClient

from core.app_settings import set_settings
from core.models import SiteStatus
from crm.models import Customer, Site
from device.models import Device, DeviceRispacs, DeviceStatus, DeviceType, DeviceWifi, Rispacs

pytestmark = pytest.mark.django_db

User = get_user_model()
DEVICE_PERMS = ["view_device", "add_device", "change_device", "delete_device", "view_devicewifi", "view_devicerispacs"]


def _uid():
    return uuid.uuid4().hex[:6]


def _internal_user(perms=DEVICE_PERMS):
    user = User.objects.create_user(username=f"dv_int_{_uid()}", password="pw")
    user.user_permissions.add(Permission.objects.get(codename="access_archie"))
    user.user_permissions.add(*Permission.objects.filter(codename__in=perms))
    return user


def _portal_user(customer, perms=DEVICE_PERMS):
    from portal.models import PortalUserProfile

    user = User.objects.create_user(username=f"dv_portal_{_uid()}", password="pw")
    profile = PortalUserProfile.objects.create(user=user, customer=customer)
    profile.customers.add(customer)
    user.user_permissions.add(*Permission.objects.filter(codename__in=perms))
    return user


def _client(user, ambito=None) -> APIClient:
    c = APIClient()
    c.force_authenticate(user=user)
    if ambito:
        session = c.session
        session["ambito"] = ambito
        session.save()
        c.cookies["sessionid"] = session.session_key
    return c


@pytest.fixture
def world():
    ss = SiteStatus.objects.get_or_create(key=f"dv_ss_{_uid()}", defaults={"label": "Active"})[0]
    dstatus = DeviceStatus.objects.get_or_create(name=f"Attivo_dv_{_uid()}")[0]
    dtype = DeviceType.objects.get_or_create(name=f"Tipo_dv_{_uid()}")[0]
    customer = Customer.objects.create(name=f"DV_{_uid()}")
    site = Site.objects.create(customer=customer, name="HQ", status=ss)

    def dev(vendor, **kw):
        return Device.objects.create(customer=customer, site=site, type=dtype, status=dstatus,
                                     serial_number=f"SN-{_uid()}", vendor=vendor, **kw)

    a, b, c = dev("Philips"), dev(""), dev("Acme")
    return {"customer": customer, "site": site, "type": dtype, "status": dstatus, "a": a, "b": b, "c": c}


def _ids(resp):
    data = resp.json()
    return {r["id"] for r in data.get("results", data)}


def test_archie_lists_only_followed(world):
    resp = _client(_internal_user()).get("/api/devices/")
    assert resp.status_code == 200
    assert _ids(resp) == {world["a"].id}


def test_archie_detail_unfollowed_404(world):
    client = _client(_internal_user())
    b = world["b"]
    assert client.get(f"/api/devices/{b.id}/").status_code == 404
    assert client.patch(f"/api/devices/{b.id}/", {"model": "X"}, format="json").status_code == 404
    assert client.delete(f"/api/devices/{b.id}/").status_code == 404
    from django.utils import timezone
    Device.objects.filter(pk=b.id).update(deleted_at=timezone.now())
    assert client.post(f"/api/devices/{b.id}/restore/").status_code == 404


def test_removed_vendor_hides_device(world):
    set_settings({"general.vendors": "Biotron"})
    assert _ids(_client(_internal_user()).get("/api/devices/")) == set()


def test_portal_sees_all_without_vendor_key(world):
    client = _client(_portal_user(world["customer"]), ambito="portal")
    resp = client.get("/api/devices/")
    assert _ids(resp) == {world["a"].id, world["b"].id, world["c"].id}
    assert all("vendor" not in r for r in resp.json()["results"])
    assert "vendor" not in client.get(f"/api/devices/{world['a'].id}/").json()


def test_superuser_in_portal_ambito_sees_all(world):
    su = User.objects.create_superuser(username=f"dv_su_{_uid()}", password="pw", email="su@example.com")
    resp = _client(su, ambito="portal").get("/api/devices/")
    assert {world["a"].id, world["b"].id, world["c"].id} <= _ids(resp)
    assert all("vendor" not in r for r in resp.json()["results"])


def test_archie_payload_has_vendor_and_filters(world):
    world["b"].vendor = "Biotron"
    world["b"].save()
    client = _client(_internal_user())
    resp = client.get("/api/devices/?vendor=Philips")
    assert _ids(resp) == {world["a"].id}
    assert resp.json()["results"][0]["vendor"] == "Philips"
    rows = client.get("/api/devices/?ordering=vendor").json()["results"]
    assert [r["vendor"] for r in rows] == ["Biotron", "Philips"]
    assert client.get(f"/api/devices/{world['a'].id}/").json()["vendor"] == "Philips"


def test_wifi_and_rispacs_of_unfollowed_hidden(world):
    for d in (world["a"], world["b"]):
        DeviceWifi.objects.create(device=d)
        DeviceRispacs.objects.create(device=d, rispacs=Rispacs.objects.create(name=f"PACS {_uid()}"))
    archie = _client(_internal_user())
    portal = _client(_portal_user(world["customer"]), ambito="portal")
    for url in ("/api/device-wifi/", "/api/device-rispacs/"):
        archie_devices = {r["device"] for r in archie.get(url).json().get("results", archie.get(url).json())}
        assert archie_devices == {world["a"].id}, url
        data = portal.get(url).json()
        assert {r["device"] for r in data.get("results", data)} == {world["a"].id, world["b"].id}, url


# ─── Scritture (Task 2) ─────────────────────────────────────────────────────

SERIAL_MSG = "Esiste già un device con questo seriale: se è un device del Portal non ancora seguito, assegnagli il vendor dall'admin."


def _payload(world, **kw):
    data = {"customer": world["customer"].id, "site": world["site"].id, "type": world["type"].id,
            "status": world["status"].id, "serial_number": f"SN-{_uid()}", "vendor": "Philips"}
    data.update(kw)
    return {k: v for k, v in data.items() if v is not None}


def test_archie_create_requires_vendor(world):
    client = _client(_internal_user())
    resp = client.post("/api/devices/", _payload(world, vendor=None), format="json")
    assert resp.status_code == 400
    assert resp.json()["vendor"] == ["Scegli il vendor."]
    resp = client.post("/api/devices/", _payload(world, vendor="Acme"), format="json")
    assert resp.json()["vendor"] == ["Scegli un vendor dall'elenco."]
    resp = client.post("/api/devices/", _payload(world), format="json")
    assert resp.status_code == 201, resp.json()
    assert resp.json()["vendor"] == "Philips"


def test_archie_create_for_customer_without_portal(world):
    client = _client(_internal_user())
    resp = client.post("/api/devices/", _payload(world), format="json")
    assert resp.status_code == 201, resp.json()
    assert resp.json()["id"] in _ids(client.get("/api/devices/"))


def test_archie_update_vendor_must_be_listed(world):
    client = _client(_internal_user())
    url = f"/api/devices/{world['a'].id}/"
    assert client.patch(url, {"vendor": "Acme"}, format="json").json()["vendor"] == ["Scegli un vendor dall'elenco."]
    assert client.patch(url, {"vendor": ""}, format="json").json()["vendor"] == ["Scegli il vendor."]
    resp = client.patch(url, {"vendor": "Biotron"}, format="json")
    assert resp.status_code == 200 and resp.json()["vendor"] == "Biotron"


def test_archie_ignores_portal_only_fields(world):
    a = world["a"]
    Device.objects.filter(pk=a.pk).update(ip="10.0.0.5", vlan=True, inventario="INV-1")
    resp = _client(_internal_user()).patch(f"/api/devices/{a.id}/", {
        "ip": "10.0.0.9", "vlan": False, "inventario": "X", "aetitle": "AE", "reparto": "Radiologia",
    }, format="json")
    assert resp.status_code == 200, resp.json()
    a.refresh_from_db()
    assert (a.ip, a.vlan, a.inventario, a.aetitle) == ("10.0.0.5", True, "INV-1", None)
    assert a.reparto == "Radiologia"


def test_archie_writes_location_fields(world):
    a = world["a"]
    resp = _client(_internal_user()).patch(f"/api/devices/{a.id}/", {"room": "Sala 2", "location": "Piano terra"}, format="json")
    assert resp.status_code == 200, resp.json()
    a.refresh_from_db()
    assert (a.room, a.location) == ("Sala 2", "Piano terra")


def test_portal_cannot_write_vendor(world):
    portal = _client(_portal_user(world["customer"]), ambito="portal")
    a = world["a"]
    assert portal.patch(f"/api/devices/{a.id}/", {"vendor": "", "model": "M2"}, format="json").status_code == 200
    a.refresh_from_db()
    assert a.vendor == "Philips" and a.model == "M2"
    resp = portal.post("/api/devices/", _payload(world, vendor="Philips"), format="json")
    assert resp.status_code == 201, resp.json()
    assert Device.objects.get(pk=resp.json()["id"]).vendor == ""


def test_archie_duplicate_serial_message(world):
    archie = _client(_internal_user())
    serial = world["b"].serial_number  # device del Portal non seguito
    resp = archie.post("/api/devices/", _payload(world, serial_number=serial), format="json")
    assert resp.status_code == 400
    assert resp.json()["serial_number"] == [SERIAL_MSG]
    resp = archie.patch(f"/api/devices/{world['a'].id}/", {"serial_number": serial}, format="json")
    assert resp.json()["serial_number"] == [SERIAL_MSG]
    portal = _client(_portal_user(world["customer"]), ambito="portal")
    resp = portal.post("/api/devices/", _payload(world, serial_number=serial, vendor=None), format="json")
    assert resp.json()["serial_number"] == ["Device con questo Numero seriale esiste già."]


# ─── Revisione finale ───────────────────────────────────────────────────────

def test_archie_cannot_link_wifi_or_rispacs_to_unfollowed_device(world):
    perms = DEVICE_PERMS + ["add_devicewifi", "change_devicewifi", "add_devicerispacs"]
    archie = _client(_internal_user(perms))
    b = world["b"]  # non seguito
    resp = archie.post("/api/device-wifi/", {"device": b.id}, format="json")
    assert resp.status_code == 400, resp.json()
    assert resp.json()["device"] == ["Device non trovato."]
    pacs = Rispacs.objects.create(name=f"PACS {_uid()}")
    resp = archie.post("/api/device-rispacs/", {"device": b.id, "rispacs": pacs.id}, format="json")
    assert resp.status_code == 400, resp.json()
    assert resp.json()["device"] == ["Device non trovato."]
    wifi = DeviceWifi.objects.create(device=world["a"])
    resp = archie.patch(f"/api/device-wifi/{wifi.id}/", {"device": b.id}, format="json")
    assert resp.status_code == 400
    assert DeviceWifi.objects.get(pk=wifi.id).device_id == world["a"].id


def test_portal_cannot_filter_or_sort_by_vendor(world):
    portal = _client(_portal_user(world["customer"]), ambito="portal")
    assert _ids(portal.get("/api/devices/?vendor=Philips")) == {world["a"].id, world["b"].id, world["c"].id}
    plain = [r["id"] for r in portal.get("/api/devices/").json()["results"]]
    by_vendor = [r["id"] for r in portal.get("/api/devices/?ordering=vendor").json()["results"]]
    by_vendor_desc = [r["id"] for r in portal.get("/api/devices/?ordering=-vendor").json()["results"]]
    assert by_vendor == plain == by_vendor_desc
