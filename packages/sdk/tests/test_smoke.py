from importlib.resources import files

import shelter_core


def test_the_package_is_typed() -> None:
    assert files(shelter_core).joinpath("py.typed").is_file()
