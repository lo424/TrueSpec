// Assignment storage and validation for the Student Assignment Dashboard.
export const STORAGE_KEY = 'student-dashboard.assignments.v1';

export function loadAssignments() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveAssignments(list) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

/** Returns { ok, errors } where errors maps field → message. */
export function validateAssignment(input) {
  const errors = {};
  const title = String(input.title ?? '');
  if (!title.trim()) errors.title = 'Title is required.';
  else if (title.trim().length > 100) errors.title = 'Title must be 100 characters or fewer.';
  if (!input.course) errors.course = 'Choose a course.';
  if (!input.due) errors.due = 'Due date is required.';
  else {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.due);
    const d = m ? new Date(`${input.due}T00:00:00`) : null;
    const year = m ? Number(m[1]) : 0;
    if (!d || Number.isNaN(d.getTime()) || year < 2000 || year > 2100) errors.due = 'Enter a valid due date between 2000 and 2100.';
  }
  return { ok: Object.keys(errors).length === 0, errors };
}
