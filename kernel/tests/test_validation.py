import pytest
from pydantic import BaseModel, Field, ValidationError, field_validator
from shelter.validation import explain, issues, summarize
from shelter_core import Issue


class Inner(BaseModel):
    level: int = Field(ge=0)


class Form(BaseModel):
    name: str
    inner: Inner

    @field_validator("name")
    @classmethod
    def no_spaces(cls, value: str) -> str:
        if " " in value:
            raise ValueError("no spaces")
        return value


def refusal(data: object) -> ValidationError:
    with pytest.raises(ValidationError) as caught:
        Form.model_validate(data)
    return caught.value


def test_summarize_says_where_and_what_for_each_problem() -> None:
    err = refusal({"name": "a b", "inner": {"level": -1}})

    assert summarize(err, "it") == (
        "name: Value error, no spaces; inner.level: Input should be greater than or equal to 0"
    )


def test_summarize_names_a_problem_with_the_whole_value() -> None:
    assert summarize(refusal(3), "the form") == (
        "the form: Input should be a valid dictionary or instance of Form"
    )


def test_explain_says_any_error() -> None:
    assert explain(refusal(3), "it").startswith("it: ")
    assert explain(RuntimeError("broken"), "it") == "broken"


def test_issues_place_each_problem_with_its_context_as_text() -> None:
    found = issues(refusal({"name": "a b", "inner": {"level": -1}}))

    assert found == (
        Issue(("name",), "value_error", "Value error, no spaces", {"error": "no spaces"}),
        Issue(
            ("inner", "level"),
            "greater_than_equal",
            "Input should be greater than or equal to 0",
            {"ge": 0},
        ),
    )
