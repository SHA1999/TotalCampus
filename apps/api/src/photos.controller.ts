import { Body, Controller, Get, Header, Headers, Param, Post, StreamableFile } from '@nestjs/common'
import { findPhotos, readPhoto, removePhoto, savePhoto } from '@campus/domain'
import { run } from './session'

@Controller('photos')
export class PhotosController {
  @Get(':id')
  @Header('X-Content-Type-Options', 'nosniff')
  async open(@Headers('authorization') auth: string, @Param('id') id: string) {
    return new StreamableFile(await run(auth, (tx) => readPhoto(tx, id)), { type: 'image/jpeg' })
  }
  // Tells which people on a screen have a photo.
  @Post('find') find(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => findPhotos(tx, body))
  }
  // The body is the photo itself, already cropped by the browser.
  @Post(':who') save(
    @Headers('authorization') auth: string,
    @Param('who') who: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => savePhoto(tx, who, body))
  }
  @Post(':who/remove') remove(@Headers('authorization') auth: string, @Param('who') who: string) {
    return run(auth, (tx) => removePhoto(tx, who))
  }
}
