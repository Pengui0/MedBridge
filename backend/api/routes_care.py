"""
Care Chain — Real hospital data with GPS coordinates.
Condition-specific facility matching with Bengaluru hospital database.
Auth required on match endpoint.
"""
import logging
import math
from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from backend.core.security import get_current_user

logger = logging.getLogger("medbridge.care")
router = APIRouter()


class CareRequest(BaseModel):
    condition: str
    location: str = ""
    insurance: Optional[str] = ""
    lat: Optional[float] = 12.9716
    lng: Optional[float] = 77.5946


HOSPITALS = [
    {"name": "NIMHANS", "lat": 12.9433, "lng": 77.5965, "type": "Govt. Tertiary", "capabilities": ["neurology","psychiatry","icu","trauma"], "emergency": True, "beds": 950, "rating": 4.5, "cost": "Free–₹100"},
    {"name": "St. John's Medical College", "lat": 12.9298, "lng": 77.6212, "type": "Teaching Hospital", "capabilities": ["cardiology","cath_lab","neurology","orthopedics","icu","nicu","burn_unit","trauma"], "emergency": True, "beds": 1350, "rating": 4.6, "cost": "₹200–₹2000"},
    {"name": "Jayadeva Institute of Cardiology", "lat": 12.9144, "lng": 77.5960, "type": "Cardiac Specialty", "capabilities": ["cardiology","cath_lab","cardiac_surgery","icu"], "emergency": True, "beds": 650, "rating": 4.7, "cost": "Free–₹500"},
    {"name": "Victoria Hospital (BMC&RI)", "lat": 12.9577, "lng": 77.5730, "type": "Govt. Hospital", "capabilities": ["general_surgery","orthopedics","icu","trauma","burn_unit","obstetrics"], "emergency": True, "beds": 1500, "rating": 4.1, "cost": "Free–₹50"},
    {"name": "Manipal Hospital (Old Airport Rd)", "lat": 12.9611, "lng": 77.6489, "type": "Private Multispecialty", "capabilities": ["cardiology","cath_lab","neurology","neurosurgery","orthopedics","icu","nicu","trauma","organ_transplant"], "emergency": True, "beds": 600, "rating": 4.7, "cost": "₹800–₹5000"},
    {"name": "Narayana Health City", "lat": 12.8460, "lng": 77.6725, "type": "Private Multispecialty", "capabilities": ["cardiology","cath_lab","cardiac_surgery","neurology","orthopedics","icu","nicu","trauma","organ_transplant"], "emergency": True, "beds": 3000, "rating": 4.8, "cost": "₹500–₹4000"},
    {"name": "Aster CMI Hospital", "lat": 13.0472, "lng": 77.5758, "type": "Private Hospital", "capabilities": ["cardiology","cath_lab","neurology","orthopedics","icu","trauma"], "emergency": True, "beds": 500, "rating": 4.5, "cost": "₹600–₹3000"},
    {"name": "BGS Gleneagles Global", "lat": 12.9080, "lng": 77.5340, "type": "Private Multispecialty", "capabilities": ["cardiology","cath_lab","neurology","neurosurgery","orthopedics","icu","trauma","organ_transplant"], "emergency": True, "beds": 500, "rating": 4.6, "cost": "₹700–₹4000"},
    {"name": "MS Ramaiah Memorial Hospital", "lat": 13.0310, "lng": 77.5650, "type": "Teaching Hospital", "capabilities": ["general_surgery","orthopedics","cardiology","icu","trauma","obstetrics"], "emergency": True, "beds": 800, "rating": 4.3, "cost": "₹300–₹2000"},
    {"name": "Fortis Hospital (Bannerghatta)", "lat": 12.8900, "lng": 77.5980, "type": "Private Hospital", "capabilities": ["cardiology","cath_lab","neurology","orthopedics","icu"], "emergency": True, "beds": 250, "rating": 4.4, "cost": "₹800–₹4000"},
    {"name": "Sakra World Hospital", "lat": 12.9352, "lng": 77.6986, "type": "Private Hospital", "capabilities": ["general_surgery","orthopedics","icu","neurology"], "emergency": True, "beds": 350, "rating": 4.3, "cost": "₹600–₹3000"},
    {"name": "KC General Hospital", "lat": 12.9980, "lng": 77.5710, "type": "Govt. Hospital", "capabilities": ["general_surgery","orthopedics","obstetrics","icu"], "emergency": True, "beds": 400, "rating": 3.8, "cost": "Free–₹50"},
    {"name": "Bowring Hospital", "lat": 12.9870, "lng": 77.6050, "type": "Govt. Hospital", "capabilities": ["general_surgery","orthopedics","icu"], "emergency": True, "beds": 600, "rating": 3.7, "cost": "Free"},
    {"name": "Indira Gandhi Institute of Child Health", "lat": 12.9560, "lng": 77.5890, "type": "Govt. Pediatric", "capabilities": ["pediatrics","nicu","icu"], "emergency": True, "beds": 300, "rating": 4.2, "cost": "Free–₹100"},
    {"name": "Vani Vilas Hospital", "lat": 12.9590, "lng": 77.5720, "type": "Govt. Maternity", "capabilities": ["obstetrics","nicu","gynecology"], "emergency": True, "beds": 500, "rating": 4.0, "cost": "Free"},
    {"name": "Apollo Hospital (Bannerghatta)", "lat": 12.8830, "lng": 77.5970, "type": "Private Multispecialty", "capabilities": ["cardiology","cath_lab","neurology","orthopedics","icu","nicu","trauma","organ_transplant"], "emergency": True, "beds": 700, "rating": 4.6, "cost": "₹1000–₹5000"},
    {"name": "PHC Varthur", "lat": 12.9435, "lng": 77.7420, "type": "Govt. PHC", "capabilities": ["general_medicine","obstetrics","basic_lab"], "emergency": False, "beds": 30, "rating": 3.5, "cost": "Free"},
    {"name": "PHC Kengeri", "lat": 12.9100, "lng": 77.4850, "type": "Govt. PHC", "capabilities": ["general_medicine","obstetrics"], "emergency": False, "beds": 20, "rating": 3.4, "cost": "Free"},
    {"name": "PHC Yelahanka", "lat": 13.1010, "lng": 77.5940, "type": "Govt. PHC", "capabilities": ["general_medicine","basic_lab"], "emergency": False, "beds": 25, "rating": 3.6, "cost": "Free"},
    {"name": "NIMHANS OPD (Psychiatry)", "lat": 12.9430, "lng": 77.5970, "type": "Govt. Psychiatric", "capabilities": ["psychiatry","counselling","therapy"], "emergency": False, "beds": 200, "rating": 4.5, "cost": "Free–₹100"},
    {"name": "Govt. Dental College & Hospital", "lat": 12.9600, "lng": 77.5750, "type": "Govt. Dental", "capabilities": ["dental","oral_surgery"], "emergency": False, "beds": 50, "rating": 4.0, "cost": "Free–₹200"},
    {"name": "Manipal College of Dental Sciences", "lat": 12.9615, "lng": 77.6485, "type": "Private Dental", "capabilities": ["dental","orthodontics","oral_surgery"], "emergency": False, "beds": 40, "rating": 4.4, "cost": "₹300–₹2000"},
    {"name": "Narayana Nethralaya", "lat": 12.9590, "lng": 77.6430, "type": "Eye Hospital", "capabilities": ["ophthalmology","retina","cataract","glaucoma"], "emergency": False, "beds": 120, "rating": 4.7, "cost": "₹200–₹1500"},
    {"name": "Minto Ophthalmic Hospital", "lat": 12.9630, "lng": 77.5740, "type": "Govt. Eye Hospital", "capabilities": ["ophthalmology","cataract"], "emergency": False, "beds": 80, "rating": 3.9, "cost": "Free–₹50"},
]

CONDITION_CAPABILITIES = {
    "Fever / Infection": ["general_medicine", "basic_lab", "icu"],
    "Chest Pain": ["cardiology", "cath_lab", "cardiac_surgery", "icu"],
    "Trauma / Injury": ["trauma", "orthopedics", "general_surgery", "icu"],
    "Mental Health": ["psychiatry", "counselling", "therapy"],
    "Maternity Care": ["obstetrics", "nicu", "gynecology"],
    "Chronic Disease": ["general_medicine", "icu"],
    "Ophthalmology": ["ophthalmology", "retina", "cataract"],
    "Dental": ["dental", "oral_surgery", "orthodontics"],
}

SELF_CARE = {
    "Fever / Infection": ["Stay hydrated (ORS or coconut water)", "Paracetamol 500mg every 6h if temp >38.5°C", "Rest; avoid strenuous activity", "Seek care if fever persists >3 days or >39.5°C"],
    "Chest Pain": ["Call 108 immediately if severe or with breathlessness", "Chew aspirin 325mg if cardiac event suspected", "Do NOT drive yourself to hospital", "Sit upright; loosen tight clothing"],
    "Mental Health": ["Call iCall: 9152987821", "NIMHANS helpline: 080-46110007", "Avoid alcohol and stimulants", "Inform a trusted person about how you're feeling"],
    "Dental": ["Clove oil on affected tooth for temporary relief", "Avoid very hot/cold foods", "Salt-water rinse 3x daily", "Book dental appointment within 48h"],
}


def haversine(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    R = 6371
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlam = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlam / 2) ** 2
    return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def match_hospitals(condition: str, lat: float, lng: float) -> list:
    needed = set(CONDITION_CAPABILITIES.get(condition, ["general_medicine"]))
    results = []
    for h in HOSPITALS:
        matched = needed & set(h["capabilities"])
        if not matched:
            continue
        dist = haversine(lat, lng, h["lat"], h["lng"])
        eta = round(dist * 3.5)
        results.append({
            **h,
            "distance_km": round(dist, 1),
            "eta_min": eta,
            "matched_capabilities": list(matched),
        })
    results.sort(key=lambda x: (x["distance_km"]))
    return results[:8]


@router.post("/match")
def match(req: CareRequest, current_user: dict = Depends(get_current_user)):
    if not req.condition:
        raise HTTPException(status_code=422, detail="condition is required.")

    lat = req.lat if req.lat is not None else 12.9716
    lng = req.lng if req.lng is not None else 77.5946

    hospitals = match_hospitals(req.condition, lat, lng)
    self_care = SELF_CARE.get(req.condition, [
        "Stay hydrated and rest",
        "Monitor symptoms closely",
        "Seek medical attention if symptoms worsen",
    ])
    return {
        "hospitals": hospitals,
        "self_care": self_care,
        "condition": req.condition,
        "search_lat": lat,
        "search_lng": lng,
    }


@router.get("/conditions")
def get_conditions():
    """Return available condition categories (no auth required — used for dropdowns)."""
    return {"conditions": list(CONDITION_CAPABILITIES.keys())}
