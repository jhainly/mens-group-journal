import { useState } from "react";
import { abilities, causes, energy, experiences, organization, people, statements } from "@/data/shape";
import { pages, pageSize, type Answers } from "@/lib/shape";
import styles from "./Shape.module.css";

type Props = { answers: Answers; page: number; change: (patch: Partial<Answers>) => void };

export function Questions({ answers, page, change }: Props) {
  const { field } = pages[page];
  if (field === "experiences") {
    return <>
      <p>These private reflections are optional. Share only what you want to remember. You can leave any space blank.</p>
      {experiences.map(([name, prompt], index) => (
        <label className="field" key={name}>
          <strong>{name}</strong>{prompt}
          <textarea maxLength={4000} rows={4} value={answers.experiences[index]}
            onChange={e => change({ experiences: replace(answers.experiences, index, e.target.value) })} />
        </label>
      ))}
    </>;
  }
  if (field === "people" || field === "causes") {
    const options = field === "people" ? people : causes;
    const selected = answers[field];
    return <Heart options={options} selected={selected} update={values => change({ [field]: values })} />;
  }
  if (field === "abilities") {
    return <Skills selected={answers.abilities} update={values => change({ abilities: values })} />;
  }
  const isGift = field === "gifts";
  const offset = isGift ? page * pageSize : 0;
  const questions = isGift ? statements.slice(offset, offset + pageSize).map(text => [text])
    : field === "energy" ? energy : organization;
  const options = isGift ? ["Never", "Sometimes", "Usually", "Always"] : ["1", "2", "3", "4"];
  return <>
    <p>{isGift ? "Think about how often each statement is true of you today. Choose 0 for never and 3 for consistently true."
      : "Choose the number closest to what comes naturally to you. 1 favors the left statement and 4 favors the right."}</p>
    {questions.map(([prompt, left, right], i) => {
      const index = offset + i;
      return (
        <fieldset key={index} className={styles.question}>
          <legend><span>{index + 1}.</span> {prompt}</legend>
          {!isGift && <div className={styles.ends}><span>{left}</span><span>{right}</span></div>}
          <div className={styles.scale}>
            {options.map((label, position) => {
              const value = isGift ? position : position + 1;
              return <label key={value}>
                <input type="radio" name={field + index} value={value} checked={answers[field][index] === value}
                  onChange={() => change({ [field]: replace(answers[field], index, value) })} />
                <span>{isGift && <b>{value}</b>}{label}</span>
              </label>;
            })}
          </div>
        </fieldset>
      );
    })}
  </>;
}

function replace<T>(values: T[], index: number, value: T) {
  return values.map((item, i) => i === index ? value : item);
}

type Choices = { options: string[]; selected: string[]; update: (values: string[]) => void; limit?: number };

function Checklist({ options, selected, update, limit }: Choices) {
  return <div className={styles.checks}>
    {options.map(option => {
      const checked = selected.includes(option);
      return <label key={option}>
        <input type="checkbox" checked={checked} disabled={!checked && selected.length === limit}
          onChange={() => update(checked ? selected.filter(item => item !== option) : [...selected, option])} />
        {option}
      </label>;
    })}
  </div>;
}

function Heart({ options, selected, update }: Choices) {
  const [other, setOther] = useState("");
  const choices = [...options, ...selected.filter(item => !options.includes(item))];
  const match = choices.find(item => item.toLowerCase() === other.trim().toLowerCase());
  return <>
    <p>Pick up to six priorities for your profile. Aim for three to six if you can. Uncheck a choice to make room for another.</p>
    <Checklist options={choices} selected={selected} update={update} limit={6} />
    <form className={styles.other} onSubmit={e => {
      e.preventDefault();
      const value = match ?? other.trim();
      if (!value || selected.length >= 6 || selected.includes(value)) return;
      update([...selected, value]);
      setOther("");
    }}>
      <label className="field">Other
        <input maxLength={80} disabled={selected.length === 6} value={other} onChange={e => setOther(e.target.value)} />
      </label>
      <button className="button secondary" disabled={!other.trim() || selected.length === 6 || selected.includes(match ?? "")}>Add</button>
    </form>
  </>;
}

function Skills({ selected, update }: Omit<Choices, "options">) {
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const sections = Object.entries(abilities).map(([name, items]) => ({
    name, options: items.filter(item => (name + " " + item).toLowerCase().includes(query))
  })).filter(group => group.options.length);
  return <>
    <label className="field">Choose all that apply
      <input type="search" placeholder="Search skills or categories" value={search} onChange={e => setSearch(e.target.value)} />
    </label>
    {!sections.length && <p>No matches. Try another search.</p>}
    {sections.map(({ name, options }) => (
      <section key={name}>
        <h3>{name}</h3>
        <Checklist options={options} selected={selected} update={update} />
      </section>
    ))}
  </>;
}
