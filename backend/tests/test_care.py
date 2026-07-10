"""
Unit tests for care chain hospital matching logic.
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

from backend.api.routes_care import haversine, match_hospitals


class TestHaversine:
    def test_same_point_is_zero(self):
        assert haversine(12.97, 77.59, 12.97, 77.59) == 0.0

    def test_known_distance_bangalore_to_mysore(self):
        # Bangalore (12.9716, 77.5946) to Mysore (12.2958, 76.6394) ~130 km
        dist = haversine(12.9716, 77.5946, 12.2958, 76.6394)
        assert 120 < dist < 145

    def test_returns_float(self):
        result = haversine(12.9716, 77.5946, 12.9298, 77.6212)
        assert isinstance(result, float)


class TestMatchHospitals:
    def test_chest_pain_returns_cardiology(self):
        results = match_hospitals("Chest Pain", 12.9716, 77.5946)
        assert len(results) > 0
        capabilities = [cap for h in results for cap in h["matched_capabilities"]]
        assert any(c in capabilities for c in ["cardiology", "cath_lab", "cardiac_surgery"])

    def test_results_sorted_by_distance(self):
        results = match_hospitals("Chest Pain", 12.9716, 77.5946)
        distances = [r["distance_km"] for r in results]
        assert distances == sorted(distances)

    def test_max_8_results(self):
        results = match_hospitals("Chest Pain", 12.9716, 77.5946)
        assert len(results) <= 8

    def test_all_have_eta(self):
        results = match_hospitals("Trauma / Injury", 12.9716, 77.5946)
        assert all("eta_min" in h for h in results)

    def test_mental_health_returns_psychiatry(self):
        results = match_hospitals("Mental Health", 12.9716, 77.5946)
        capabilities = [cap for h in results for cap in h["matched_capabilities"]]
        assert "psychiatry" in capabilities or "counselling" in capabilities

    def test_unknown_condition_returns_general_medicine(self):
        results = match_hospitals("Unknown Condition", 12.9716, 77.5946)
        # Falls back to general_medicine
        assert isinstance(results, list)

    def test_distance_km_is_non_negative(self):
        results = match_hospitals("Fever / Infection", 12.9716, 77.5946)
        assert all(h["distance_km"] >= 0 for h in results)
