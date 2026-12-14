import { useState } from 'react';

interface Slide {
  emoji: string;
  title: string;
  text: string;
  extra?: string;
}

const SLIDES: Slide[] = [
  {
    emoji: '🎰',
    title: 'Добро пожаловать в BurNomer!',
    text: 'Ты — оператор генератора автомобильных номеров. Крути номера, собирай редкие экземпляры и превращай их в деньги.',
    extra: 'Пройди 7 шагов — и ты будешь знать всё.',
  },
  {
    emoji: '🎰',
    title: 'Генератор',
    text: 'Кнопка «КРУТИТЬ» стоит 2 500 ₽ и запускает барабаны. Кулдаун — 10 секунд. Прокачай мультипрокрутку, чтобы крутить ×2–×4 за раз.',
    extra: 'Первые 75 000 ₽ уже на твоём балансе — крути смело!',
  },
  {
    emoji: '💎',
    title: 'Редкость = цена',
    text: 'Каждый номер имеет редкость: обычный → необычный → редкий → эпический → мифический → легендарный → секрет.',
    extra: 'Чем реже комбинация — тем дороже: от 1 500 ₽ до сотен тысяч за один номер.',
  },
  {
    emoji: '💰',
    title: 'Что делать с номерами',
    text: 'Продай номер сразу и получи деньги — или поставь его в слот: он приносит 0,5% своей цены каждый час, пока стоит.',
    extra: 'Лучшие номера — в слоты, остальное — на продажу.',
  },
  {
    emoji: '⚡',
    title: 'Прокачка',
    text: '5 веток за внутриигровые деньги: Скорость (быстрее крутка), Удача (редче и дороже номера), Мультипрокрутка, Автопродажа и Слоты.',
    extra: 'Прокачка — главный способ зарабатывать больше с каждой круткой.',
  },
  {
    emoji: '🍀',
    title: 'Магазин баффов',
    text: 'За Telegram-звёзды: зелья удачи ×2–×10, быстрая крутка, деньги ×2 и гарантированные эпик/мифик номера.',
    extra: 'Баффы активируются в магазине и действуют ограниченное время.',
  },
  {
    emoji: '🏆',
    title: 'Топ и Розыгрыш',
    text: 'Соревнуйся с другими игроками по балансу. Когда идёт розыгрыш — у всех равные стартовые условия, а топ-3 забирают NFT-призы.',
    extra: 'Кончились деньги? Бесплатная крутка каждые 10 минут — не выпадай из игры.',
  },
  {
    emoji: '👍',
    title: 'Готов!',
    text: 'Совет на старт: сразу поставь лучшие номера в слоты — доход капает даже пока ты не в игре. Продавай остальное и вкладывай в прокачку.',
    extra: 'Удачи! Погнали крутить.',
  },
];

export function Tutorial({ open, onClose }: { open: boolean; onClose(): void }) {
  const [step, setStep] = useState(0);
  if (!open) return null;
  const slide = SLIDES[step]!;
  const last = step === SLIDES.length - 1;

  return (
    <div className="tutorial-backdrop">
      <div className="tutorial-card card">
        <button className="tutorial-skip" onClick={onClose}>
          Пропустить
        </button>
        <div className="tutorial-emoji">{slide.emoji}</div>
        <div className="tutorial-title">{slide.title}</div>
        <p className="tutorial-text">{slide.text}</p>
        {slide.extra && <p className="tutorial-extra">{slide.extra}</p>}
        <div className="tutorial-dots">
          {SLIDES.map((_, i) => (
            <span key={i} className={i === step ? 'active' : ''} />
          ))}
        </div>
        <button
          className="btn btn-primary"
          onClick={() => (last ? onClose() : setStep(step + 1))}
        >
          {last ? 'НАЧАТЬ ИГРАТЬ' : 'ДАЛЕЕ'}
        </button>
      </div>
    </div>
  );
}
