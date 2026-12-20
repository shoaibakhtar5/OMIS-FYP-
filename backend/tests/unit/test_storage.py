"""Recording folders are shared with the worker and the recorder (docker-compose)."""

import os
import stat

import pytest

from app.core.storage import SHARED_FOLDER_MODE, RecordingStorage


@pytest.mark.skipif(os.name != "posix", reason="Windows has no group permissions")
def test_a_new_folder_is_group_writable_and_keeps_its_group(tmp_path):
    storage = RecordingStorage(tmp_path)

    name = storage.new_upload_folder()

    mode = stat.S_IMODE((tmp_path / name).stat().st_mode)
    assert mode == SHARED_FOLDER_MODE
    assert mode & stat.S_IWGRP and mode & stat.S_ISGID


def test_a_new_folder_is_created_inside_the_root(tmp_path):
    name = RecordingStorage(tmp_path).new_upload_folder("abc")
    assert (tmp_path / name).is_dir()
