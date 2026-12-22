import { Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common'
import {
  keepLibraryPlace,
  library,
  libraryItem,
  librarySubjects,
  removeLibraryItem,
  saveForLater,
  saveLibraryItem,
} from '@campus/domain'
import { actor, fileTicket, run } from './session'

// A picture cannot send the session header, so each cover gets a signed address.
const withCover = <T extends { cover: string | null }>(auth: string, item: T): T => ({
  ...item,
  cover: item.cover && 'learning/media/' + fileTicket(actor(auth), item.cover),
})

@Controller('library')
export class LibraryController {
  @Get() async list(@Headers('authorization') auth: string, @Query() query: unknown) {
    const page = await run(auth, (tx) => library(tx, query))
    return { ...page, rows: page.rows.map((x) => withCover(auth, x)) }
  }
  @Get('subjects') subjects(@Headers('authorization') auth: string) {
    return run(auth, librarySubjects)
  }
  @Get(':id') async item(@Headers('authorization') auth: string, @Param('id') id: string) {
    return withCover(auth, await run(auth, (tx) => libraryItem(tx, id)))
  }
  @Post() save(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveLibraryItem(tx, body))
  }
  @Post(':id/remove') remove(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => removeLibraryItem(tx, id, body))
  }
  @Post(':id/place') place(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => keepLibraryPlace(tx, id, body))
  }
  @Post(':id/saved') later(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => saveForLater(tx, id, body))
  }
}
