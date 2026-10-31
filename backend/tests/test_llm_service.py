import pytest

from services.llm_service import (
    _new_unique_tags,
    _parse_duplicate_groups,
    _parse_tags_response,
)


def test_parse_tags_response_accepts_fenced_array_and_deduplicates():
    response = '```json\n["Politik", " Politik ", "Wirtschaft"]\n```'

    assert _parse_tags_response(response) == ["Politik", "Wirtschaft"]


def test_parse_tags_response_accepts_object_shape():
    assert _parse_tags_response('{"tags": ["Energie", "Klima"]}') == ["Energie", "Klima"]


def test_parse_tags_response_rejects_unexpected_shape():
    with pytest.raises(ValueError, match="JSON array"):
        _parse_tags_response('{"labels": ["Energie"]}')


def test_new_unique_tags_preserves_primary_and_caps_total():
    assert _new_unique_tags(
        ["Politik", "Wirtschaft"],
        ["politik", "Klima", "Energie", "Gesellschaft", "EU", "Wahl"],
    ) == ["Klima", "Energie", "Gesellschaft", "EU"]


def test_parse_duplicate_groups_accepts_markdown_json_fence():
    response = "```json\n[[3, 1], [2, 4]]\n```"

    assert _parse_duplicate_groups(response, article_count=4) == [[1, 3], [2, 4]]


def test_parse_duplicate_groups_ignores_singletons():
    assert _parse_duplicate_groups("[[1], [2, 3]]", article_count=3) == [[2, 3]]


def test_parse_duplicate_groups_rejects_overlapping_groups():
    with pytest.raises(ValueError, match="overlapping"):
        _parse_duplicate_groups("[[1, 2], [2, 3]]", article_count=3)


def test_parse_duplicate_groups_rejects_invalid_indexes():
    with pytest.raises(ValueError, match="invalid article index"):
        _parse_duplicate_groups("[[1, 5]]", article_count=3)
