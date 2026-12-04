from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session, undefer

from gonaki.api.deps import FieldAccess, current_user, db
from gonaki.api.schemas import ScanOut
from gonaki.api.security import AuthError, Tokens
from gonaki.config import Settings, get_settings
from gonaki.db.models import Scan, User

router = APIRouter(prefix="/scans", tags=["scans"])


@router.get("/{scan_id}", response_model=ScanOut)
def get_scan(scan_id: int, user: User = Depends(current_user), session: Session = Depends(db),
             settings: Settings = Depends(get_settings)):
    scan = session.scalars(select(Scan).where(Scan.id == scan_id, Scan.field_id.in_(FieldAccess.visible_ids(user)))).first()

    if scan is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Scan not found")
    return ScanOut.of(scan, Tokens(settings).image_token(scan.id))


@router.get("/{scan_id}/{image}.png")
def scan_image(scan_id: int, image: str, t: str = Query(...), session: Session = Depends(db),
               settings: Settings = Depends(get_settings)):
    if image not in ("health", "change"):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such image")
    try:
        allowed = Tokens(settings).read(t, "image") == scan_id
    except AuthError:
        allowed = False
    if not allowed:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Link expired")

    column = Scan.health_png if image == "health" else Scan.change_png
    data = session.scalars(select(Scan).options(undefer(column)).where(Scan.id == scan_id)).first()
    png = getattr(data, f"{image}_png", None) if data else None
    if not png:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Image not ready")

    return Response(png, media_type="image/png", headers={"Cache-Control": "private, max-age=86400",
                                                          "Cross-Origin-Resource-Policy": "cross-origin"})
