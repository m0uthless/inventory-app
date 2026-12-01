"""Ogni colonna delle tabelle di Archie è ordinabile: il server accetta tutti gli
ordinamenti che il frontend manda (in su e in giù) senza errori."""
import uuid

import pytest
from rest_framework.test import APIClient

from core.testing import make_archie_user

pytestmark = pytest.mark.django_db

CASES = {
    "/api/area-tasks/": ["id", "priority_rank", "status_rank", "assigned_to__last_name", "comments_count"],
    "/api/issues/": ["id", "priority_rank", "status_rank"],
    "/api/audit-events/": ["actor__username", "object_repr"],
    "/api/contracts/": ["contract_type", "status"],
    "/api/inventories/": ["location"],
    "/api/servicenow-cases/": ["short_description", "external_url"],
    "/api/maintenance-plans/": ["customer__name", "first_type_label", "schedule_type", "completed_count", "is_active"],
    "/api/maintenance-plans/todo/": ["inventory_name", "type_label", "plan_title", "last_date"],
    "/api/purchase-order-entries/": ["report_rank", "followed_by__first_name"],
    "/api/maintenance-events/": ["result", "plan__customer__name", "target_name", "plan__title", "tech__last_name", "has_pdf"],
}


@pytest.mark.parametrize("url,field", [(u, f) for u, fs in CASES.items() for f in fs])
def test_ordering_accepted(url, field):
    user = make_archie_user(username=f"ord_{uuid.uuid4().hex[:6]}", password="pw", is_superuser=True)
    c = APIClient(); c.force_authenticate(user)
    for o in (field, f"-{field}"):
        r = c.get(url, {"ordering": o})
        assert r.status_code == 200, (url, o, r.status_code, getattr(r, "data", None))
