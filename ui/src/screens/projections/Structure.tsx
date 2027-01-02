import { Fragment } from 'preact';

import { FieldType } from '../../components/FieldType';
import { plural } from '../../format';
import { entityPath } from '../../routes';
import { type Level, type LevelField, ordered } from '../../structure';

type Props = { server: string; level: Level };

export function Structure({ server, level }: Props) {
  return (
    <ul class="structure">
      <Node server={server} level={level} />
    </ul>
  );
}

function Node({ server, level }: Props) {
  return (
    <li class="node">
      <Box server={server} level={level} />
      {level.levels.length > 0 && (
        <ul class="levels">
          {level.levels.map((child) => (
            <Node key={child.name} server={server} level={child} />
          ))}
        </ul>
      )}
    </li>
  );
}

function Box({ server, level: { kind, name, entity, on, since, fields, order, paging, checks } }: Props) {
  const reads = `${entity.name} v${entity.version}`;
  const href = entityPath(server, entity.name, entity.version, 'design');
  const sorts = ordered(order);
  return (
    <article class={`box ${kind}`} aria-label={name ?? reads}>
      <div class="head">
        <div class="title">
          {name === undefined ? <a href={href}>{reads}</a> : <span class="mono">{name}</span>}
          {since !== null && <span class="since">since #{since}</span>}
          {kind !== 'root' && <span class="chip">{kind}</span>}
        </div>
        {name !== undefined && (
          <div class="sub">
            <a href={href}>{reads}</a>
          </div>
        )}
        {on.map(({ field, parentField }, index) => (
          <div key={field} class="sub mono">
            {index === 0 ? 'on' : 'and'} {field} = {parentField}
          </div>
        ))}
      </div>
      {fields.length > 0 ? (
        <ul class="fields">
          {fields.map((field) => (
            <Field key={field.name} server={server} field={field} />
          ))}
        </ul>
      ) : (
        <div class="none">no fields of its own</div>
      )}
      {(sorts.length > 0 || paging || checks > 0) && (
        <div class="foot">
          <div>
            {sorts.length > 0 && (
              <div class="line">
                Ordered by:{' '}
                {sorts.map((sort, index) => (
                  <Fragment key={sort}>
                    {index > 0 && ', '}
                    <span class="sort">{sort}</span>
                  </Fragment>
                ))}
              </div>
            )}
            {paging && <div class="line">Default page size: {paging.pageSize}</div>}
            {paging && <div class="line">Max page size: {paging.pageMax}</div>}
          </div>
          {checks > 0 && <span class="checks">{plural(checks, 'check')}</span>}
        </div>
      )}
    </article>
  );
}

function Field({ server, field: { name, type, json, key, nullable, from, since } }: { server: string; field: LevelField }) {
  return (
    <li>
      <span class="name">{name}</span>
      {from !== undefined && <span class="from">← {from}</span>}
      {key && <span class="key">KEY</span>}
      {nullable && <span class="nullable">nullable</span>}
      {since !== null && <span class="since">since #{since}</span>}
      <span class="type">
        <FieldType server={server} type={type} />
      </span>
      {json && <span class="json">{json}</span>}
    </li>
  );
}
