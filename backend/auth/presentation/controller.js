import { body, json, HttpError } from '../../shared/http.js';
import { CredentialsDto, ProfileDto, CreateEmployeeDto, UpdateEmployeeDto } from './dto.js';

export function accountsController(service,directory,jwt) {
  const roleFor=directory.roleFor;
  return async function route(req, res, path) {
    if (req.method === 'POST' && (path === '/register' || path === '/login')) {
      const register = path === '/register';
      const user = await service.authenticate(CredentialsDto.parse(await body(req)), register);
      if (!await directory.active(user.id)) throw new HttpError(403, 'La cuenta está desactivada.');
      const role = register ? 'guest' : await roleFor(user.id);
      json(res, register ? 201 : 200, { success: true, token: jwt.issue(user.id, role), user: { ...user, role } });
      return true;
    }
    if (path === '/profile' && (req.method === 'GET' || req.method === 'PUT')) {
      const { id } = jwt.identity(req);
      if (!await directory.active(id)) throw new HttpError(401, 'La cuenta está desactivada.');
      const role = await roleFor(id);
      const fields = req.method === 'PUT' ? ProfileDto.parse(await body(req)) : undefined;
      json(res, 200, { success: true, user: { ...await service.profile(id, fields), role } });
      return true;
    }
    if (path === '/staff' && req.method === 'GET') {
      json(res, 200, { success: true, employees: await directory.list(jwt.identity(req)) });
      return true;
    }
    if (path === '/staff' && req.method === 'POST') {
      json(res, 201, { success: true, employee: await directory.create(jwt.identity(req), CreateEmployeeDto.parse(await body(req))) });
      return true;
    }
    if (/^\/staff\/\d+$/.test(path) && req.method === 'PUT') {
      json(res, 200, { success: true, employee: await directory.update(jwt.identity(req), Number(path.split('/').pop()), UpdateEmployeeDto.parse(await body(req))) });
      return true;
    }
    if (path === '/customers' && req.method === 'GET') {
      json(res, 200, { success: true, customers: await directory.customers(jwt.identity(req)) });
      return true;
    }
    return false;
  }
}
