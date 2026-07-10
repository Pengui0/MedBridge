"""
Unit tests for symptom assessment logic.
Run: pytest backend/tests/ -v
"""
import pytest
import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

from backend.api.routes_symptom import compute_urgency, infer_conditions, SymptomAnswers


def make_answers(**kwargs):
    defaults = dict(bodyPart="Head", severity=3, duration="1 day", onset="Gradual", associated=[], description="")
    return SymptomAnswers(**{**defaults, **kwargs})


# ── compute_urgency ───────────────────────────────────────────────────────────

class TestComputeUrgency:
    def test_severity_9_is_high(self):
        assert compute_urgency(make_answers(severity=9)) == "high"

    def test_severity_10_is_high(self):
        assert compute_urgency(make_answers(severity=10)) == "high"

    def test_shortness_of_breath_is_high(self):
        assert compute_urgency(make_answers(associated=["Shortness of breath"])) == "high"

    def test_sweating_is_high(self):
        assert compute_urgency(make_answers(associated=["Sweating"])) == "high"

    def test_chest_severity_6_is_high(self):
        assert compute_urgency(make_answers(bodyPart="Chest", severity=6)) == "high"

    def test_chest_severity_5_not_high(self):
        result = compute_urgency(make_answers(bodyPart="Chest", severity=5))
        assert result != "high"

    def test_severity_6_is_medium(self):
        assert compute_urgency(make_answers(severity=6)) == "medium"

    def test_three_associated_is_medium(self):
        assert compute_urgency(make_answers(associated=["A", "B", "C"])) == "medium"

    def test_long_duration_is_medium(self):
        assert compute_urgency(make_answers(duration="More than 2 weeks")) == "medium"

    def test_low_severity_no_flags_is_low(self):
        assert compute_urgency(make_answers(severity=2)) == "low"


# ── infer_conditions ──────────────────────────────────────────────────────────

class TestInferConditions:
    def test_head_returns_headache(self):
        conds = infer_conditions(make_answers(bodyPart="Head"))
        names = [c["name"] for c in conds]
        assert "Tension Headache" in names

    def test_head_with_fever_includes_sinusitis(self):
        conds = infer_conditions(make_answers(bodyPart="Head", associated=["Fever or chills"]))
        names = [c["name"] for c in conds]
        assert "Sinusitis / Infection" in names

    def test_chest_with_breath_includes_respiratory(self):
        conds = infer_conditions(make_answers(bodyPart="Chest", associated=["Shortness of breath"]))
        names = [c["name"] for c in conds]
        assert "Respiratory Infection" in names

    def test_chest_no_breath_includes_musculoskeletal(self):
        conds = infer_conditions(make_answers(bodyPart="Chest"))
        names = [c["name"] for c in conds]
        assert "Musculoskeletal Pain" in names

    def test_abdomen_returns_gastroenteritis(self):
        conds = infer_conditions(make_answers(bodyPart="Abdomen"))
        names = [c["name"] for c in conds]
        assert "Gastroenteritis" in names

    def test_unknown_body_part_returns_fallback(self):
        conds = infer_conditions(make_answers(bodyPart="Elbow"))
        assert len(conds) > 0

    def test_max_three_conditions_returned(self):
        conds = infer_conditions(make_answers(bodyPart="Head", associated=["Fever or chills"]))
        assert len(conds) <= 3

    def test_likelihood_is_integer(self):
        conds = infer_conditions(make_answers(bodyPart="Chest"))
        for c in conds:
            assert isinstance(c["likelihood"], int)
            assert 0 <= c["likelihood"] <= 100
