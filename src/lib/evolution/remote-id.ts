/**
 * `remote_instance_id` vai para o PATH de chamadas à VPS, inclusive as
 * feitas com a chave global (`/instance/delete/:id`). A Evolution Go
 * devolve um UUID no `create` (SPEC 048 §1.3); qualquer outra coisa é dado
 * corrompido ou adulterado e não chega à URL.
 */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class InvalidRemoteInstanceIdError extends Error {
  constructor() {
    // Sem o valor na mensagem: ela vai para log e para `leftovers`.
    super('remote_instance_id is not a UUID — refusing to call the VPS');
    this.name = 'InvalidRemoteInstanceIdError';
  }
}

/** Devolve o próprio id quando é um UUID; lança caso contrário. */
export function assertRemoteInstanceId(value: string): string {
  if (!UUID_PATTERN.test(value)) throw new InvalidRemoteInstanceIdError();
  return value;
}
