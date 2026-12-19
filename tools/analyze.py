"""Read upstream metadata statically. Never import apps or execute upstream code."""
import argparse
import ast
import json
import subprocess
from collections import Counter
from pathlib import Path


def is_whitelisted(decorator):
    target = decorator.func if isinstance(decorator, ast.Call) else decorator
    return (isinstance(target, ast.Name) and target.id == "whitelist"
            or isinstance(target, ast.Attribute) and target.attr == "whitelist")


def describe(path):
    meta = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(meta, dict) or meta.get("doctype") != "DocType":
        return None
    fields = meta.get("fields", [])
    edges = [{"field": f.get("fieldname"), "kind": f["fieldtype"], "target": f.get("options")}
             for f in fields if f.get("fieldtype") in ("Link", "Table", "Table MultiSelect", "Dynamic Link")]
    handlers = []
    controller = path.with_suffix(".py")
    if controller.exists():
        try:
            tree = ast.parse(controller.read_text(encoding="utf-8"))
            handlers = sorted({n.name for n in ast.walk(tree) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))
                               and (n.name in ("validate", "on_submit", "on_cancel", "on_update", "after_insert", "before_save", "before_insert")
                                    or any(is_whitelisted(d) for d in n.decorator_list))})
        except SyntaxError:
            handlers = ["unparsed"]
    return dict(name=meta["name"], module=meta.get("module"), child=bool(meta.get("istable")),
                fields=len(fields), required=[f.get("fieldname") for f in fields if f.get("reqd")],
                roles=sorted({p["role"] for p in meta.get("permissions", []) if p.get("role")}),
                links=edges, hooks=handlers)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path, help="Parent of cloned frappe, crm, education, lms, erpnext, payments and hrms repos")
    parser.add_argument("--output", type=Path, default=Path(".local/analysis"))
    args = parser.parse_args()
    result, report = {}, ["# Frappe source inventory", "", "Static metadata from local checkouts. Revisions identify each checkout’s HEAD. Run with clean working trees for reproducibility. Counts include configuration and child records. Static links exclude dynamic references. These definitions guide discovery and do not map directly to SQL tables.", "", "| Repository | Revision | DocTypes | Child types | Static links |", "|---|---|---:|---:|---:|"]
    for name in ("frappe", "crm", "education", "lms", "erpnext", "payments", "hrms"):
        repo = args.root / name
        if not (repo / ".git").exists():
            print(f"Skipping missing checkout {name}")
            continue
        revision = subprocess.check_output(["git", "-C", str(repo), "rev-parse", "HEAD"], text=True).strip()
        types = []
        for path in sorted((repo / name).glob("**/doctype/*/*.json")):
            entity = describe(path)
            if entity:
                types.append(dict(entity, source=path.relative_to(repo).as_posix()))
        result[name] = dict(revision=revision, entities=types)
        edges = sum(link["kind"] != "Dynamic Link" for e in types for link in e["links"])
        report.append(f"| {name} | [{revision[:8]}](https://github.com/frappe/{name}/tree/{revision}) | {len(types)} | {sum(e['child'] for e in types)} | {edges} |")
    if not result:
        parser.error("No checkouts found")
    owners = {}
    for name, app in result.items():
        for item in app["entities"]:
            owners.setdefault(item["name"], set()).add(name)
    report.extend(["", "## Static dependencies", "", "Counts are field definitions, including repeated targets. Unresolved or ambiguous targets need manual review. Runtime calls and generated fields require separate checks.", ""])
    for name, app in result.items():
        refs = Counter()
        for item in app["entities"]:
            for edge in item["links"]:
                if edge["kind"] == "Dynamic Link":
                    continue
                targets = sorted(owners.get(edge["target"], ()))
                edge["repositories"] = targets
                if len(targets) != 1:
                    refs["review"] += 1
                elif targets[0] != name:
                    refs[targets[0]] += 1
        report.append("- **" + name + "** references " + (", ".join(f"{k} ({v})" for k, v in refs.most_common()) or "only internal types") + ".")
    report.extend(["", "## Review queue", ""])
    unresolved, skipped, dynamic = [], [], 0
    for name, app in result.items():
        for item in app["entities"]:
            if "unparsed" in item["hooks"]:
                skipped.append(f"- {name} / {item['name']}")
            for edge in item["links"]:
                if edge["kind"] == "Dynamic Link":
                    dynamic += 1
                elif len(edge["repositories"]) != 1:
                    unresolved.append(f"- {name} / {item['name']} / {edge['field']} → {edge['target']}")
    report.extend([f"{sum(len(a['entities']) for a in result.values()):,} definitions scanned across {len(result)} repositories. "
                   f"{dynamic} dynamic links require runtime context. {len(skipped)} controllers had syntax errors for this Python version. "
                   f"{len(unresolved)} static references lack a unique match in these checkouts.", ""])
    report.extend(unresolved + skipped)
    selected = {"CRM Lead", "CRM Deal", "Student Applicant", "Student", "Program Enrollment", "Student Group", "Guardian", "Fee Schedule", "Sales Invoice", "Payment Entry", "LMS Batch Enrollment", "LMS Enrollment", "LMS Course"}
    report.extend(["", "## First workflows", "", "Each link points to the original definition. The scanner lists selected lifecycle hooks and whitelisted handler names from the corresponding controller.", ""])
    selected.update({"Academic Year", "Course Enrollment", "Student Promotion", "Student Promotion Student"})
    for name, app in result.items():
        for item in app["entities"]:
            if item["name"] in selected:
                url = f"https://github.com/frappe/{name}/blob/{app['revision']}/{item['source']}"
                report.extend([f"### [{item['name']}]({url})", "", "Required fields — " + (", ".join(item["required"]) or "none declared") + ".", "", "Controller — " + (", ".join(item["hooks"]) or "no matching hooks") + ".", ""])
    args.output.mkdir(parents=True, exist_ok=True)
    (args.output / "inventory.json").write_text(json.dumps(result, indent=2, ensure_ascii=False)+"\n", encoding="utf-8")
    (args.output / "inventory.md").write_text("\n".join(report).rstrip()+"\n", encoding="utf-8")
    print("\n".join(report[:14]))


if __name__ == "__main__":
    main()
