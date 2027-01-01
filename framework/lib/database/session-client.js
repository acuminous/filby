import { Client } from 'pg';

import { sql } from './sql.js';

export class SessionClient extends Client {

  connect(callback) {
    if (!callback) return new Promise((resolve, reject) => {
      this.connect((err) => (err ? reject(err) : resolve(this)));
    });
    super.connect((err) => {
      if (err) return callback(err);
      this.query(sql.sessions.setOutputStyles, (err) => {
        if (!err) return callback();
        this.end(() => callback(err));
      });
    });
  }
}
