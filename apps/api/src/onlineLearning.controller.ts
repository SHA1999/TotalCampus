import { Body, Controller, Get, Headers, Param, Post } from '@nestjs/common'
import {
  classPosts,
  copyLessons,
  courses,
  keepAnswers,
  learnerCourses,
  learnerOpenCourse,
  learnerPosts,
  openCourse,
  questionBank,
  removeLearnerPost,
  removePost,
  saveCourse,
  saveLearnerPost,
  savePost,
  saveQuestion,
  saveOnlineRoom,
  startWork,
  takeCourseTest,
} from '@campus/domain'
import { run } from './session'

// Online classes, discussion, timed quizzes, the question bank and self-paced courses.
@Controller('learning')
export class OnlineLearningController {
  @Post('rooms') room(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveOnlineRoom(tx, body))
  }
  @Post('copy') copy(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => copyLessons(tx, body))
  }
  @Get('classes/:section/:subject/posts') posts(
    @Headers('authorization') auth: string,
    @Param('section') section: string,
    @Param('subject') subject: string,
  ) {
    return run(auth, (tx) => classPosts(tx, section, subject))
  }
  @Post('posts') post(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => savePost(tx, body))
  }
  @Post('posts/:id/remove') remove(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => removePost(tx, id))
  }
  @Get('classes/:section/:subject/questions') bank(
    @Headers('authorization') auth: string,
    @Param('section') section: string,
    @Param('subject') subject: string,
  ) {
    return run(auth, (tx) => questionBank(tx, section, subject))
  }
  @Post('questions') question(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveQuestion(tx, body))
  }
  @Get('courses') courses(@Headers('authorization') auth: string) {
    return run(auth, courses)
  }
  @Get('courses/:id') course(@Headers('authorization') auth: string, @Param('id') id: string) {
    return run(auth, (tx) => openCourse(tx, id))
  }
  @Post('courses') saveCourse(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveCourse(tx, body))
  }
  @Get('students/:id/subjects/:subject/posts') learnerPosts(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Param('subject') subject: string,
  ) {
    return run(auth, (tx) => learnerPosts(tx, id, subject))
  }
  @Post('students/:id/subjects/:subject/posts') learnerPost(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Param('subject') subject: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => saveLearnerPost(tx, id, subject, body))
  }
  @Post('students/:id/posts/:post/remove') removeOwn(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Param('post') post: string,
  ) {
    return run(auth, (tx) => removeLearnerPost(tx, id, post))
  }
  @Post('students/:id/work/:work/start') start(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Param('work') work: string,
  ) {
    return run(auth, (tx) => startWork(tx, id, work))
  }
  @Post('students/:id/work/:work/answers') keep(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Param('work') work: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => keepAnswers(tx, id, work, body))
  }
  @Get('students/:id/courses') learnerCourses(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => learnerCourses(tx, id))
  }
  @Get('students/:id/courses/:course') learnerCourse(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Param('course') course: string,
  ) {
    return run(auth, (tx) => learnerOpenCourse(tx, id, course))
  }
  @Post('students/:id/courses/:course/test') test(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Param('course') course: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => takeCourseTest(tx, id, course, body))
  }
}
