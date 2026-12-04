import os

import pytest
from geoalchemy2.shape import from_shape

from gonaki.core.geo import FieldShape
from gonaki.core.pricing import ScanPricer
from gonaki.core.sentinel import FieldImagery, SceneCatalog
from gonaki.db.models import Field, Job, Scan, User
from gonaki.services.scans import ScanService

pytestmark = pytest.mark.skipif(not os.environ.get("GONAKI_NETWORK_TESTS"), reason="reads Sentinel-2 over the network")


def test_quote_and_process_a_field_near_kura(session):
    shape = FieldShape.from_pin(8.430, 11.770, 5.0)
    owner = User(phone="+2348030000001")
    session.add(owner)
    session.flush()
    field = Field(owner_id=owner.id, name="Kura rice", crop="rice", season="rainy", boundary=from_shape(shape.polygon, 4326),
                  hectares=shape.hectares, mgrs_tile=shape.mgrs_tile)
    session.add(field)
    session.flush()
    service = ScanService(session, FieldImagery(SceneCatalog("https://sentinel-cogs.s3.us-west-2.amazonaws.com")),
                          ScanPricer(60, 100, 9.0), lookback_days=30)

    quote = service.quote(field)
    scan = Scan(field_id=field.id, trigger="manual", status="queued", scene_id=quote.scene.id, price_ngn=quote.price.naira)
    session.add(scan)
    session.flush()
    service.process(scan)

    assert quote.available and quote.price.naira == 300
    assert scan.status == "done"
    assert scan.summary["field_ha"] == pytest.approx(5.0, rel=0.1)
    assert len(scan.image_corners) == 4
    assert scan.health_png.startswith(b"\x89PNG")
    assert session.query(Job).filter_by(kind="report").count() >= 1
