import { loadAssignments, saveAssignments, validateAssignment } from './store.js';

const $ = (id) => document.getElementById(id);
const form = $('assignment-form');
const fields = { title: $('title'), course: $('course'), due: $('due') };
let assignments = loadAssignments();

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function showErrors(errors) {
  for (const key of Object.keys(fields)) {
    const el = $(`${key}-error`);
    const msg = errors[key];
    el.textContent = msg || '';
    el.hidden = !msg;
    fields[key].setAttribute('aria-invalid', msg ? 'true' : 'false');
  }
}

function resetForm() {
  form.reset();
  $('edit-id').value = '';
  $('save').textContent = 'Add assignment';
  $('form-heading').textContent = 'Add assignment';
  $('cancel-edit').hidden = true;
  showErrors({});
}

function formatDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function render() {
  const course = $('filter-course').value;
  const status = $('filter-status').value;
  const today = todayISO();
  const visible = assignments
    .filter((a) => !course || a.course === course)
    .filter((a) => status === 'all' || (status === 'done' ? a.completed : !a.completed))
    .sort((a, b) => a.due.localeCompare(b.due));

  const list = $('list');
  list.replaceChildren(
    ...visible.map((a) => {
      const li = document.createElement('li');
      li.className = `item${a.completed ? ' done' : ''}`;
      li.dataset.testid = 'assignment-item';
      li.setAttribute('data-testid', 'assignment-item');
      const overdue = !a.completed && a.due < today;
      li.innerHTML = `
        <input type="checkbox" id="done-${a.id}" ${a.completed ? 'checked' : ''}>
        <div class="meta">
          <label for="done-${a.id}" class="title"></label>
          <span class="details"><span class="course"></span> · Due <time datetime="${a.due}">${formatDate(a.due)}</time></span>
        </div>
        ${overdue ? '<span class="badge overdue" data-testid="overdue-badge">Overdue</span>' : ''}
        ${a.completed ? '<span class="badge complete">Completed</span>' : ''}
        <button type="button" class="edit">Edit</button>`;
      li.querySelector('.title').textContent = a.title;
      li.querySelector('.course').textContent = a.course;
      li.querySelector('input').setAttribute('aria-label', `Mark "${a.title}" complete`);
      li.querySelector('.edit').setAttribute('aria-label', `Edit "${a.title}"`);
      li.querySelector('input').addEventListener('change', (e) => {
        a.completed = e.target.checked;
        saveAssignments(assignments);
        render();
      });
      li.querySelector('.edit').addEventListener('click', () => startEdit(a));
      return li;
    }),
  );
  $('empty').hidden = visible.length > 0;
  $('empty').textContent = assignments.length ? 'No assignments match these filters.' : 'No assignments yet. Add your first one.';
  const open = assignments.filter((a) => !a.completed).length;
  $('count').textContent = `${open} open · ${assignments.length - open} completed`;
}

function startEdit(a) {
  $('edit-id').value = a.id;
  fields.title.value = a.title;
  fields.course.value = a.course;
  fields.due.value = a.due;
  $('save').textContent = 'Save changes';
  $('form-heading').textContent = 'Edit assignment';
  $('cancel-edit').hidden = false;
  fields.title.focus();
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const input = { title: fields.title.value, course: fields.course.value, due: fields.due.value };
  const { ok, errors } = validateAssignment(input);
  showErrors(errors);
  if (!ok) return;
  const editId = $('edit-id').value;
  if (editId) {
    const a = assignments.find((x) => x.id === editId);
    if (a) Object.assign(a, { title: input.title.trim(), course: input.course, due: input.due });
  } else {
    assignments.push({ id: crypto.randomUUID(), title: input.title.trim(), course: input.course, due: input.due, completed: false });
  }
  saveAssignments(assignments);
  resetForm();
  render();
});

$('cancel-edit').addEventListener('click', resetForm);
$('filter-course').addEventListener('change', render);
$('filter-status').addEventListener('change', render);
render();
