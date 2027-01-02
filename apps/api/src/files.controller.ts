import { Body, Controller, Get, Headers, Param, Post, Res } from '@nestjs/common'
import { Readable } from 'node:stream'
import { filePart, type FileAddress } from '@campus/contracts'
import {
  captionsName,
  createFile,
  fileInfo,
  readCaptions,
  readFilePart,
  removeCaptions,
  saveCaptions,
  saveFilePart,
} from '@campus/domain'
import { actor, attempt, fileTicket, openTicket, run } from './session'

type Reply = {
  code: (status: number) => Reply
  headers: (values: Record<string, string | number>) => Reply
  send: (body?: unknown) => void
}
const attachment = (kind: string) =>
  kind.startsWith('application/vnd') || kind === 'application/epub+zip'

@Controller('learning')
export class LearningFilesController {
  @Post('files') create(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => createFile(tx, body))
  }
  @Post('files/:id/parts/:part') part(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Param('part') part: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => saveFilePart(tx, id, part, body))
  }
  @Get('files/:id') async open(@Headers('authorization') auth: string, @Param('id') id: string) {
    const { file, captions } = await run(auth, async (tx) => {
      const file = await fileInfo(tx, id)
      return { file, captions: await captionsName(tx, file.id) }
    })
    const path = 'learning/media/' + fileTicket(actor(auth), file.id)
    return {
      path,
      captions: captions ? { name: captions, path: path + '/captions' } : null,
    } satisfies FileAddress
  }
  @Post('files/:id/captions') caption(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => saveCaptions(tx, id, body))
  }
  @Post('files/:id/captions/remove') uncaption(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => removeCaptions(tx, id))
  }
  @Get('media/:ticket/captions') async captions(
    @Param('ticket') ticket: string,
    @Res() reply: Reply,
  ) {
    const { session, file: id } = openTicket(ticket)
    const text = await attempt(
      () => session,
      (tx) => readCaptions(tx, id),
    )
    reply
      .headers({
        'Content-Type': 'text/vtt; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      })
      .send(text)
  }
  @Get('media/:ticket') async media(
    @Param('ticket') ticket: string,
    @Headers('range') range: string | undefined,
    @Res() reply: Reply,
  ) {
    const { session, file: id } = openTicket(ticket)
    const file = await attempt(
      () => session,
      (tx) => fileInfo(tx, id),
    )
    const read = (part: number) =>
      attempt(
        () => session,
        (tx) => readFilePart(tx, id, part),
      )
    const name = encodeURIComponent(file.name).replace(
      /['()*]/g,
      (c) => '%' + c.charCodeAt(0).toString(16),
    )
    reply.headers({
      'Content-Type': file.kind + (file.kind === 'text/plain' ? '; charset=utf-8' : ''),
      'Content-Disposition':
        (attachment(file.kind) ? 'attachment' : 'inline') + "; filename*=UTF-8''" + name,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Accept-Ranges': 'bytes',
    })
    const asked = /^bytes=(\d*)-(\d*)$/.exec(range ?? '')
    if (asked && (asked[1] || asked[2])) {
      // "bytes=-500" asks for the end of the file.
      const start = asked[1] ? Number(asked[1]) : Math.max(0, file.bytes - Number(asked[2]))
      const last = asked[1] && asked[2] ? Number(asked[2]) : file.bytes - 1
      if (start >= file.bytes || last < start)
        return reply
          .code(416)
          .headers({ 'Content-Range': 'bytes */' + file.bytes })
          .send()
      const first = Math.floor(start / filePart)
      // A video player leaves the end open and asks for the next range itself, so it gets one stored
      // part. A PDF reader names both ends and needs all of it.
      const open = !asked[1] || !asked[2]
      const end = Math.min(last, file.bytes - 1, open ? (first + 1) * filePart - 1 : Infinity)
      async function* range() {
        for (let part = first; part * filePart <= end; part++) {
          const from = part * filePart
          yield (await read(part)).subarray(Math.max(0, start - from), end + 1 - from)
        }
      }
      return reply
        .code(206)
        .headers({
          'Content-Range': `bytes ${start}-${end}/${file.bytes}`,
          'Content-Length': end + 1 - start,
        })
        .send(Readable.from(range()))
    }
    async function* whole() {
      for (let part = 0; part * filePart < file.bytes; part++) yield await read(part)
    }
    reply.headers({ 'Content-Length': file.bytes }).send(Readable.from(whole()))
  }
}
