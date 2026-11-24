"""Find a field's slot and node in a model's form."""

from pydantic import BaseModel
from shelter.forms import form_of
from shelter_core.form_spec import Node, ObjectNode, Slot


def slot(model: type[BaseModel], name: str) -> Slot:
    root = form_of(model).root
    assert isinstance(root, ObjectNode)
    return next(s for s in root.fields if s.name == name)


def node[N: Node](model: type[BaseModel], name: str, kind: type[N]) -> N:
    found = slot(model, name).node
    assert isinstance(found, kind)
    return found
