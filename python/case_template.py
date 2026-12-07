"""Read the column layout of an optional test-case template."""

import csv
from io import BytesIO
import json
import posixpath
import re
import sys
from xml.etree import ElementTree as ET
from zipfile import BadZipFile, ZipFile


ALIASES = {
    "number": "序号",
    "id": "用例编号|测试用例编号|用例ID|编号|caseid|testcaseid|id",
    "title": "测试场景|用例名称|测试用例名称|用例标题|场景|测试标题|标题|title|scenario|casename|testcasename",
    "path": "模块|业务路径|功能模块|功能点|测试模块|module|feature",
    "test_layer": "测试层|测试类型|testtype|testlayer",
    "case_type": "用例类型",
    "priority": "优先级|用例优先级|重要级别|级别|priority|level",
    "remark": "备注|用例备注|测试备注|说明|注意事项|remark|notes",
    "page": "页面入口|页面路由|入口页面|页面地址|page|pageroute",
    "area": "功能区|页面功能区|功能分组|area|section",
    "requirements": "验收编号|需求编号|需求ID|requirementid|requirements",
    "preconditions": "前置条件|前提条件|用例前置条件|precondition|preconditions",
    "data": "测试数据|输入数据|数据|testdata",
    "steps": "测试步骤|操作步骤|执行步骤|步骤描述|步骤|teststeps|steps",
    "expected": "预期结果|预期|期望结果|断言|expected|expectedresult",
    "actual": "实际结果|实测结果|actual|actualresult",
    "execution": "执行状态|测试状态|执行结果|测试结果|executionstatus|teststatus",
    "decision": "评审状态|评审结果|评审结论|最新版本评审结果|reviewstatus|reviewresult",
    "checks": "评审意见|评审备注|评审明细|reviewnotes",
    "evidence": "源码依据|源码证据|证据|evidence",
}


def heading_key(heading):
    return re.sub(r"[\s_\-]", "", heading.lstrip("\ufeff").strip().rstrip("*＊").casefold())


FIELDS = {heading_key(alias): field for field, aliases in ALIASES.items() for alias in aliases.split("|")}
AUTHORING_FIELDS = {"title", "path", "page", "area", "preconditions", "data", "steps", "expected"}


def authoring_columns(template):
    if not template:
        return []
    return [{"header": header, "field": field} for header in template["headers"]
            if (field := FIELDS.get(heading_key(header))) in AUTHORING_FIELDS]


def xlsx_headers(data):
    def read_xml(book, path):
        if book.getinfo(path).file_size > 4 * 1024**2:
            raise ValueError("模板工作表过大，请上传只含表头的副本。")
        xml = book.read(path).decode("utf-8-sig")
        if re.search(r"<!\s*(DOCTYPE|ENTITY)\b", xml, re.I):
            raise ValueError("模板的 XML 格式不受支持。")
        return ET.fromstring(xml)

    with ZipFile(BytesIO(data)) as book:
        workbook = read_xml(book, "xl/workbook.xml")
        sheet = workbook.find("./{*}sheets/{*}sheet")
        if sheet is None:
            raise ValueError("模板没有可读取的工作表。")
        sheet_id = next((value for attr, value in sheet.attrib.items() if attr.endswith("}id")), None)
        relations = read_xml(book, "xl/_rels/workbook.xml.rels")
        relation = next((item for item in relations if item.get("Id") == sheet_id), None)
        if relation is None or not relation.get("Type", "").endswith("/worksheet"):
            raise ValueError("模板的第一个工作表不可读取。")
        target = relation.get("Target", "")
        path = posixpath.normpath(target.lstrip("/") if target.startswith("/") else "xl/" + target)
        if relation.get("TargetMode") == "External" or not path.startswith("xl/worksheets/"):
            raise ValueError("模板的第一个工作表不可读取。")
        row = read_xml(book, path).find("./{*}sheetData/{*}row")
        if row is None or row.get("r", "1") != "1":
            return []
        shared = []
        if "xl/sharedStrings.xml" in book.namelist():
            shared = ["".join(node.text or "" for node in item.iterfind(".//{*}t"))
                      for item in read_xml(book, "xl/sharedStrings.xml")]
        headers = []
        for cell in row.findall("{*}c"):
            value = cell.findtext("{*}v", "")
            if cell.get("t") == "s":
                if not value.isascii() or not value.isdecimal():
                    raise ValueError("模板的共享文本格式不受支持。")
                value = shared[int(value)]
            elif cell.get("t") == "inlineStr":
                value = "".join(node.text or "" for node in cell.iterfind("./{*}is//{*}t"))
            reference = re.fullmatch(r"([A-Z]+)1", cell.get("r", ""))
            if not reference or cell.find("{*}f") is not None:
                raise ValueError("请将模板首行设为纯文字表头。")
            column = 0
            for letter in reference[1]:
                column = column * 26 + ord(letter) - ord("A") + 1
            if value.strip() and column > 32:
                raise ValueError("模板最多支持 32 列。")
            if value.strip():
                headers.extend([""] * (column - len(headers)))
                headers[column - 1] = value
        return headers


def inspect(data, suffix):
    try:
        if suffix == ".xlsx":
            headers = xlsx_headers(data)
        else:
            try:
                decoded = data.decode("utf-8-sig")
            except UnicodeDecodeError:
                decoded = data.decode("gb18030")
            headers = next(csv.reader(decoded.splitlines(), strict=True), [])
    except (BadZipFile, KeyError, IndexError, UnicodeError, ET.ParseError, OSError, csv.Error, RuntimeError) as error:
        raise ValueError("读取模板失败，请使用有效的 Excel 或 CSV 文件。") from error
    headers = [heading.strip() for heading in headers]
    keys = [heading_key(value) for value in headers]
    if (not 1 <= len(keys) <= 32 or "" in keys or len(set(keys)) != len(keys)
            or any(len(value) > 80 or re.search(r"[\x00-\x1f]", value) for value in headers)
            or sum(map(len, headers)) > 480):
        raise ValueError("请在首行填写 1 至 32 个连续、互不重复的表头，总长度不超过 480 个字符。")
    if not any(key in FIELDS for key in keys):
        raise ValueError("没有找到可识别的用例列，例如用例编号、测试场景、操作步骤或预期结果。")
    columns = [{"header": header, "field": FIELDS.get(key, "")} for header, key in zip(headers, keys)]
    return {
        "headers": headers,
        "unmapped": [header for header, key in zip(headers, keys) if key not in FIELDS],
        "columns": columns,
    }


if __name__ == "__main__":
    try:
        print(json.dumps(inspect(sys.stdin.buffer.read(), sys.argv[1]), ensure_ascii=False))
    except ValueError as error:
        sys.exit(str(error))
