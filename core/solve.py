"""The three long calculations of the web: a whole order, one marker, and the rest of an
order that changed while the table was cutting.

They run here, or on a machine of their own when the web is on Modal (tools/modal/web.py).
Both go through `solve`, so the answers do not depend on where the web runs."""

from . import jobs, replanning


def solve(kind, args, tell, cancel, known=None):
    if kind == "plan":
        data, settings, seconds = args
        return jobs.solve_plan(data, settings, seconds, tell, cancel, known)
    if kind == "replan":
        return replanning.solve(*args, tell, cancel)
    data, settings, ratio, locks, seconds, start = args
    return jobs.solve_marker(data, settings, ratio, locks, seconds, tell, cancel, start)
