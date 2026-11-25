from importlib.resources import files

import shelter_media


def test_the_package_is_typed() -> None:
    assert files(shelter_media).joinpath("py.typed").is_file()
