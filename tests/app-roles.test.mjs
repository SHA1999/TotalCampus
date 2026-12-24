import test from 'node:test'
import assert from 'node:assert/strict'
import { roles } from '../packages/contracts/dist/index.js'
import { permissions } from '../packages/domain/dist/permissions.js'

test('Each membership profile opens only its assigned apps', () => {
  const groups = {
    CRM: ['CRM Admin', 'CRM Manager', 'CRM User', 'CRM Contractor', 'Viewer', 'Counsellor'],
    ERP: ['ERP Admin', 'Education User', 'Accounts Manager', 'Accounts User'],
    LMS: ['Moderator', 'Course Creator', 'Batch Evaluator', 'LMS Student'],
    HRMS: ['HR Manager', 'HR User', 'Leave Approver', 'Employee'],
    Portal: ['Parent', 'Student'],
  }
  assert.deepEqual([...roles].sort(), ['Admin', 'Driver', ...Object.values(groups).flat()].sort())
  assert.deepEqual(permissions([]).apps, [])
  assert.deepEqual(permissions(['Admin']).apps, ['CRM', 'ERP', 'LMS', 'HRMS'])
  for (const [app, profiles] of Object.entries(groups)) {
    for (const role of profiles) {
      const access = permissions([role])
      // Teachers and families also open the learning platform.
      const learns = ['ERP Admin', 'Education User', 'Parent', 'Student'].includes(role)
      const expected = learns ? [app, 'LMS'] : [app]
      assert.deepEqual([...access.apps].sort(), expected.sort(), role)
      assert.equal(
        access.teach,
        app === 'LMS' ? role !== 'LMS Student' : ['ERP Admin', 'Education User'].includes(role),
        role,
      )
      assert.equal(access.schoolAdmin, false, role)
      assert.equal(access.crmAdmin, role === 'CRM Admin', role)
      assert.equal(access.payment, ['ERP Admin', 'Accounts Manager'].includes(role), role)
      assert.equal(access.grade, ['Moderator', 'Batch Evaluator'].includes(role), role)
      assert.equal(access.roster, ['ERP Admin', 'Education User'].includes(role), role)
      assert.equal(access.manageAcademics, role === 'ERP Admin', role)
      assert.equal(access.hrManage, role === 'HR Manager', role)
      assert.equal(access.hrStaff, ['HR Manager', 'HR User'].includes(role), role)
      assert.equal(access.hrLeave, ['HR Manager', 'Leave Approver'].includes(role), role)
      assert.equal(access.hrSelf, role === 'Employee', role)
      assert.equal(access.family, app === 'Portal', role)
    }
  }
  // A driver has the phone app only, and nobody else drives by default.
  const driver = permissions(['Driver'])
  assert.deepEqual(
    Object.entries(driver).filter(([, value]) => value === true),
    [['driver', true]],
  )
  assert.deepEqual(driver.apps, [])
  assert.equal(permissions(['Admin']).driver, false)
  const teacher = permissions(['Course Creator', 'Employee', 'Education User'])
  assert.deepEqual(teacher.apps, ['ERP', 'LMS', 'HRMS'])
  assert.ok(teacher.lessons && !teacher.grade && !teacher.fees && !teacher.crmRead)
})
