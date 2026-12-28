"""Règles de l'agenda et de l'ordre par heure choisie, sans base."""

from datetime import UTC, datetime, timedelta

import pytest

from app.domain.agenda import first_gap, fits, free_windows, kept_slots, offers, round_up

T = datetime(2026, 1, 12, 8, tzinfo=UTC)


def m(minutes: float) -> datetime:
    return T + timedelta(minutes=minutes)


def test_free_windows_merge_what_overlaps():
    busy = [(m(40), m(60)), (m(0), m(20)), (m(50), m(70)), (m(200), m(220))]
    assert free_windows(busy, m(0), m(120)) == [(m(20), m(40)), (m(70), m(120))]
    assert free_windows([], m(0), m(10)) == [(m(0), m(10))]
    assert free_windows([(m(-30), m(200))], m(0), m(120)) == []


def test_offers_never_start_before_the_patient_can_come_and_always_fit():
    windows = [(m(0), m(35)), (m(60), m(100))]
    assert offers(windows, 20, m(0)) == [m(0), m(60), m(80)]
    assert offers(windows, 20, m(61)) == [m(80)]
    assert offers(windows, 45, m(0)) == []


@pytest.mark.parametrize("minute, rounded", [(0, 0), (0.5, 5), (3, 5), (5, 5), (56, 60)])
def test_hours_are_offered_every_five_minutes(minute, rounded):
    assert round_up(m(minute)) == m(rounded)


def test_the_first_gap_must_be_long_enough():
    windows = [(m(0), m(10)), (m(30), m(60))]
    assert first_gap(windows, 10) == m(0)
    assert first_gap(windows, 20) == m(30)
    assert first_gap(windows, 45) is None


def test_fits_checks_the_end_too():
    windows = [(m(0), m(30))]
    assert fits(windows, m(10), 20) and not fits(windows, m(15), 20)


def test_kept_slots_avoid_the_pause_and_are_released_in_time():
    day = (m(0), m(240))
    slots = kept_slots(*day, 20, None, m(-600))
    assert slots == [(m(80), m(100)), (m(160), m(180))]
    moved = kept_slots(*day, 20, (m(70), m(110)), m(-600))
    assert moved[0] == (m(110), m(130))
    assert kept_slots(*day, 20, None, m(0)) == [(m(160), m(180))]  # le premier est à 80 min
    assert kept_slots(*day, 20, None, m(50)) == []
    assert kept_slots(m(0), m(90), 20, None, m(-600)) == []  # journée trop courte
