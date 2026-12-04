# Student Assignment Dashboard — Requirements

These are the product requirements given to the AI coding assistant. KiroProof imports this file
(`requirementSources` in `kiroproof.config.json`) and links each requirement to executable tests.

## REQ-001: Assignment creation
- Category: functional
- Priority: high

Students can create an assignment with a title, a course and a due date. The new assignment appears in the list.

## REQ-002: Title validation
- Category: validation
- Priority: high

An assignment cannot be saved without a meaningful title.

### Acceptance criteria
- An empty title is rejected with an error message.
- A title containing only spaces is rejected with an error message.
- A title of exactly 100 characters is accepted.

## REQ-003: Assignment editing
- Category: functional
- Priority: medium

Students can edit an existing assignment and the list shows the updated values.

## REQ-004: Filter by course
- Category: functional
- Priority: medium

Students can filter the list to a single course; assignments from other courses are hidden.

## REQ-005: Completion status
- Category: functional
- Priority: medium

Students can mark an assignment complete and see that it is completed.

## REQ-006: Persistence
- Category: persistence
- Priority: critical

Assignments and their completion state remain after the page is refreshed.

### Acceptance criteria
- A newly created assignment is still listed after the page is refreshed.
- An assignment marked complete is still shown as completed after the page is refreshed.

## REQ-007: Overdue assignments
- Category: functional
- Priority: medium

Open assignments whose due date is in the past are labelled "Overdue".

## REQ-008: Invalid due dates
- Category: validation
- Priority: medium

Due dates outside 2000–2100 are rejected with an error message.

### Acceptance criteria
- A due date before the year 2000 is rejected with an error message.
- A due date after the year 2100 is rejected with an error message.
- Due dates in the boundary years 2000 and 2100 are accepted.

## REQ-009: Accessible form
- Category: accessibility
- Priority: medium

The dashboard has no serious or critical automated accessibility violations.

## REQ-010: Responsiveness
- Category: functional
- Priority: low

The assignment form is usable within 1.5 seconds of opening the dashboard, a new assignment appears in the list within 500 ms of submitting it, and an assignment can be added using only the keyboard.

### Acceptance criteria
- The page finishes loading and the "Add assignment" button is visible within 1500 ms of navigating to the dashboard.
- After a valid assignment is submitted, it appears in the assignment list within 500 ms.
- An assignment can be created using only the keyboard: Tab moves from Title to Course to Due date, and pressing Enter in the form submits it.
