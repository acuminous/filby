import { plural } from '../../format';
import { type Level, type LevelField, ordered } from '../../structure';

export function Structure({ root }: { root: Level }) {
  return (
    <ul class="structure">
      <Node level={root} />
    </ul>
  );
}

function Node({ level }: { level: Level }) {
  return (
    <li class="node">
      <Box level={level} />
      {level.levels.length > 0 && (
        <ul class="levels">
          {level.levels.map((child) => (
            <Node key={child.name} level={child} />
          ))}
        </ul>
      )}
    </li>
  );
}

function Box({ level: { kind, name, entity, on, since, fields, order, paging, checks } }: { level: Level }) {
  const reads = `${entity.name} v${entity.version}`;
  const lines = [ordered(order), paging && `${paging.pageSize} per page, up to ${paging.pageMax}`].filter(Boolean);
  return (
    <article class={`box ${kind}`} aria-label={name ?? reads}>
      <div class="head">
        <div class="title">
          {name === undefined ? <span class="entity">{reads}</span> : <span class="mono">{name}</span>}
          {since !== null && <span class="since">since #{since}</span>}
          <span class={`chip ${kind}`}>{kind}</span>
        </div>
        {name !== undefined && <div class="sub">{reads}</div>}
        {on.map(({ field, parentField }, index) => (
          <div key={field} class="sub mono">
            {index === 0 ? 'on' : 'and'} {field} = {parentField}
          </div>
        ))}
      </div>
      {fields.length > 0 ? (
        <ul class="fields">
          {fields.map((field) => (
            <Field key={field.name} field={field} />
          ))}
        </ul>
      ) : (
        <div class="none">no fields of its own</div>
      )}
      {(lines.length > 0 || checks > 0) && (
        <div class="foot">
          <div>
            {lines.map((line) => (
              <div key={line} class="line">
                {line}
              </div>
            ))}
          </div>
          {checks > 0 && <span class="checks">{plural(checks, 'check')}</span>}
        </div>
      )}
    </article>
  );
}

function Field({ field: { name, type, key, nullable, from, since } }: { field: LevelField }) {
  return (
    <li>
      <span class="name">{name}</span>
      {from !== undefined && <span class="from">← {from}</span>}
      {key && <span class="key">KEY</span>}
      {nullable && <span class="nullable">nullable</span>}
      {since !== null && <span class="since">since #{since}</span>}
      <span class="type">{type}</span>
    </li>
  );
}
