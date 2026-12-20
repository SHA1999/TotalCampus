import { CanActivate, HttpException, Injectable } from '@nestjs/common'
import { identityMode } from '@campus/domain'

// Routes of the built-in sign-in. They do not exist while Keycloak is in charge.
@Injectable()
export class LocalOnly implements CanActivate {
  canActivate() {
    if (identityMode() === 'local') return true
    throw new HttpException('Keycloak handles sign-in for this school.', 403)
  }
}
