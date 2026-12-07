"""Extract a project into a newly created workbench directory."""

import re
import shutil
import stat
import sys
from pathlib import Path, PureWindowsPath
from zipfile import BadZipFile, ZipFile


def unpack(archive, destination):
    with ZipFile(archive) as project:
        entries = project.infolist()
        if not entries or len(entries) > 50_000 or sum(entry.file_size for entry in entries) > 3 * 1024**3:
            raise ValueError("ZIP 为空，或解压后超过 3 GiB、5 万个文件的限制。")
        for entry in entries:
            if "\0" in entry.orig_filename:
                raise ValueError("ZIP 包含无效的项目路径。")
            parts = entry.filename.rstrip("/").split("/")
            if any(part in {"", ".", ".."} or part.endswith((" ", "."))
                   or re.search(r'[<>:"\\|?*\x00-\x1f]', part) or PureWindowsPath(part).is_reserved()
                   for part in parts):
                raise ValueError("ZIP 包含无效的项目路径。")
            kind = stat.S_IFMT(entry.external_attr >> 16)
            if kind not in {0, stat.S_IFDIR if entry.is_dir() else stat.S_IFREG} or entry.flag_bits & 1:
                raise ValueError("ZIP 包含链接、特殊文件或加密条目。")
            target = destination.joinpath(*parts)
            if entry.is_dir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                with project.open(entry) as source, target.open("xb") as output:
                    shutil.copyfileobj(source, output, 1024 * 1024)


if __name__ == "__main__":
    try:
        unpack(Path(sys.argv[1]), Path(sys.argv[2]))
    except ValueError as error:
        sys.exit(str(error))
    except (BadZipFile, OSError, NotImplementedError, RuntimeError):
        sys.exit("无法读取 ZIP。请检查文件格式、重复路径和可用磁盘空间。")
