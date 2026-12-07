#!/usr/bin/env python3
# 报告 ZIP 打包（说明书附录 B5 / T23）。
# 只用标准库：图片和视频按原样存储（ZIP_STORED），其余用 ZIP_DEFLATED。
# 参数：<运行目录> <报告目录> <输出 zip>；成功时 stdout 输出单行 JSON，
# 失败时 stderr 输出中文原因并以非 0 退出。先写 <输出>.tmp 再 os.replace。

import json
import os
import sys
import zipfile

IMAGE_EXTS = {'.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'}
VIDEO_EXTS = {'.webm', '.mp4', '.mov', '.m4v'}


def fail(message):
    sys.stderr.write(message + '\n')
    sys.exit(2)


def cleanup(path):
    try:
        os.unlink(path)
    except OSError as exc:
        sys.stderr.write(f'清理临时文件失败：{path}（{exc}）\n')


def inside(root, candidate):
    root_real = os.path.realpath(root)
    candidate_real = os.path.realpath(candidate)
    return candidate_real == root_real or candidate_real.startswith(root_real + os.sep)


def add_file(archive, source, arcname):
    ext = os.path.splitext(source)[1].lower()
    method = zipfile.ZIP_STORED if ext in IMAGE_EXTS or ext in VIDEO_EXTS else zipfile.ZIP_DEFLATED
    archive.write(source, arcname, compress_type=method)


def collect_evidence(evidence_dir, base_dir):
    """返回 [(绝对路径, zip 内相对路径)]；不跟随目录外文件。"""

    def raise_walk_error(error):
        raise error

    files = []
    for dirpath, dirnames, filenames in os.walk(evidence_dir, onerror=raise_walk_error):
        dirnames.sort()
        for name in sorted(filenames):
            full = os.path.join(dirpath, name)
            if not os.path.isfile(full):
                continue
            if not inside(base_dir, full):
                raise OSError(f'证据文件指向运行目录外部：{full}')
            rel = os.path.relpath(full, base_dir).replace(os.sep, '/')
            if rel.startswith('../') or rel == '..':
                continue
            files.append((full, rel))
    return files


def check_output_path(run_dir, report_dir, out_path):
    if inside(run_dir, out_path):
        fail('输出路径不能放在运行目录内部，以免覆盖证据文件。')
    if inside(report_dir, out_path):
        out_dir = os.path.dirname(os.path.realpath(out_path))
        out_name = os.path.basename(out_path)
        # 唯一允许的位置是报告目录下的 report.zip（说明书 T23 D 节）；
        # 其余报告目录内部路径会覆盖 report.html / report.json，一律拒绝。
        if out_dir != os.path.realpath(report_dir) or out_name != 'report.zip':
            fail('输出路径只能放在报告目录下的 report.zip，不能覆盖报告文件。')


def main(argv):
    if len(argv) != 4:
        fail('参数不正确：需要 <运行目录> <报告目录> <输出 zip>。')
    run_dir, report_dir, out_path = argv[1], argv[2], argv[3]

    if not os.path.isdir(run_dir):
        fail(f'运行目录不存在：{run_dir}')
    if not os.path.isdir(report_dir):
        fail(f'报告目录不存在：{report_dir}')

    report_html = os.path.join(report_dir, 'report.html')
    report_json = os.path.join(report_dir, 'report.json')
    for path in (report_html, report_json):
        if not os.path.isfile(path):
            fail(f'报告文件不存在：{path}')

    out_abs = os.path.abspath(out_path)
    out_dir = os.path.dirname(out_abs) or os.getcwd()
    if not os.path.isdir(out_dir):
        fail(f'输出目录不存在：{out_dir}')
    check_output_path(run_dir, report_dir, out_abs)

    tmp_path = out_abs + '.tmp'
    count = 0
    total_bytes = 0
    try:
        with zipfile.ZipFile(tmp_path, 'w', allowZip64=True) as archive:
            for source, arcname in ((report_html, 'report.html'), (report_json, 'report.json')):
                add_file(archive, source, arcname)
                count += 1
                total_bytes += os.path.getsize(source)
            evidence_dir = os.path.join(run_dir, 'evidence')
            if os.path.isdir(evidence_dir):
                for source, arcname in collect_evidence(evidence_dir, run_dir):
                    add_file(archive, source, arcname)
                    count += 1
                    total_bytes += os.path.getsize(source)
        os.replace(tmp_path, out_abs)
    except OSError as exc:
        cleanup(tmp_path)
        fail(f'打包报告 ZIP 失败：{exc}')
    except zipfile.BadZipFile as exc:
        cleanup(tmp_path)
        fail(f'打包报告 ZIP 失败：{exc}')

    sys.stdout.write(json.dumps({'ok': True, 'files': count, 'bytes': total_bytes}) + '\n')


if __name__ == '__main__':
    main(sys.argv)
