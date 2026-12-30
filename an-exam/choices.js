// Display and filter the core's legal actions. Always return the original
// payload, including the precise card instance, branch and redirect lane.
export function extraChoices(view, ru) {
  // The professor's cards and Skip are the entire browser reward screen.
  if (view.phase === 'Reward') return [];
  const say = (en, russian) => ru ? russian : en;
  const lane = key => view.questions.find(q => q.lane === key)?.lane_name ?? '?';
  const actions = [];
  const seen = new Set();
  for (const {action, focus_cost, insight_cost, formalist_reply} of view.legal_costs) {
    const kind = typeof action === 'string' ? action : Object.keys(action)[0];
    const args = action[kind];
    const card = args?.card_def_id && view.notebook_cards.find(c => c.def_id === args.card_def_id)?.name;
    const argument = args?.argument_id != null && view.arguments.find(a => a.id === args.argument_id);
    const target = argument && !argument.concealed ? argument.lane : null;
    if (formalist_reply) {
      const index = view.hand.findIndex(c => c.instance_id === args?.instance_id);
      const label = kind === 'PlayCard' ? say('That’s an axiom.', 'Это аксиома.')
        : say('Let me justify that.', 'Сейчас обосную.');
      const cost = (index < 0 ? '' : '[' + (index + 1) + '] ' + view.hand[index].name + '. ')
        + say('Attention: ', 'Внимание: ') + focus_cost;
      actions.push({action, kind, args, label, cost, target: formalist_reply, formalist: true});
      continue;
    }
    let label;
    switch (kind) {
      case 'PrepPeek': label = say('Peek at the next card', 'Подсмотреть верхнюю карту'); break;
      case 'PrepDraw': label = say('Draw an extra card', 'Взять ещё одну карту'); break;
      case 'PrepIntent': label = say('Check opening pressure', 'Узнать давление в первом ходу'); break;
      case 'ListenDoor': label = say('Listen at the door', 'Прислушаться за дверью'); break;
      case 'InspectBlackboard':
        if (view.board_answered) continue;
        label = say('Find the mistake on the board', 'Найти ошибку на доске');
        break;
      case 'BoardCorrectionAnswer': label = say('Step ', 'Шаг ') + args.choice; break;
      case 'InspectRegisterStamp':
        // The stamp can be checked again after finding the other documents.
        label = view.stamp_read ? say('Compare the stamp again', 'Ещё раз сверить печать')
          : say('Inspect the register stamp', 'Рассмотреть печать на ведомости');
        break;
      case 'EncounterSilentStudent':
        // Present the initial decision once, then the student's return favour.
        if (view.silent_student_met) {
          if (!view.silent_student_helped || view.silent_student_met > 1 || args.help) continue;
          label = say('Read the student’s hint', 'Прочитать подсказку студента');
        } else {
          label = args.help ? say('Lend the silent student your notes', 'Дать конспект молчаливому студенту')
            : say('Walk past the student', 'Пройти мимо студента');
        }
        break;
      case 'RadiatorRest': label = say('Warm up: reduce fatigue', 'Погреться: снизить усталость'); break;
      case 'RadiatorNotes': label = say('Read the notes: peek at the next card', 'Прочитать записку: узнать верхнюю карту'); break;
      case 'ToggleSecondArgument':
        label = args.enabled ? say('Exam III: invite a second challenge', 'Экзамен III: попросить второй довод')
          : say('Exam III: withdraw the request', 'Экзамен III: отозвать просьбу');
        break;
      case 'CoatroomTrade': label = say('Give up ', 'Отдать карту «') + card + (ru ? '»' : ''); break;
      case 'InspectAwayDesk': label = say('1: Search the desk drawer', '1: Заглянуть в ящик стола'); break;
      case 'InspectAwayDesks': label = say('2: Check the back desks', '2: Осмотреть задние парты'); break;
      case 'InspectAwayRadiator': label = say('3: Look behind the radiator', '3: Заглянуть за батарею'); break;
      case 'ReturnToSeat': label = say('0: Return to your seat', '0: Вернуться на место'); break;
      case 'ContestArgument': label = say('Contest', 'Оспорить'); break;
      case 'ContestBranch': label = say('Case ', 'Случай ') + args.branch; break;
      case 'ContestSupport': label = say('Attack the premise', 'Оспорить предпосылку'); break;
      case 'ConcedeArgument': label = say('Concede', 'Уступить'); break;
      case 'SpendInsight': label = args.redirect_lane ? say('Redirect to ', 'Перевести на ') + lane(args.redirect_lane) : say('Delay', 'Отложить'); break;
      case 'ReinforceArgument': label = say('Reinforce', 'Укрепить'); break;
      case 'WithdrawStudentArgument': label = say('Withdraw', 'Отозвать'); break;
      default: continue;
    }
    const key = JSON.stringify(action);
    if (seen.has(key)) continue;
    seen.add(key);
    if (args?.instance_id != null) {
      const index = view.hand.findIndex(c => c.instance_id === args.instance_id);
      label += '  [' + (index + 1) + '] ' + view.hand[index].name;
    }
    if (focus_cost) label += say('  Attention −', '  Внимание −') + focus_cost;
    if (insight_cost) label += say('  Insight −', '  Инсайт −') + insight_cost;
    actions.push({action, kind, args, label, target, argument});
  }
  return actions;
}

export function offerChoice(view, choice) {
  const action = {accept:'AcceptAlternative', decline:'DeclineAlternative'}[choice];
  return view.phase === 'Play' && view.legal.includes(action) ? action : null;
}

// Keep each exchange together. Selecting a hand card brings its legal
// replies forward without hiding the other responses or auto-spending it.
export function responseGroups(rows, selectedUid) {
  const groups = new Map();
  for (const row of rows) {
    const key = row.formalist ? 'objection' : row.argument?.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const rank = row => row.args?.instance_id === selectedUid ? 0
    : ['ConcedeArgument', 'WithdrawStudentArgument'].includes(row.kind) ? 2 : 1;
  return Array.from(groups.values(), group => group.sort((a, b) => rank(a) - rank(b)))
    .sort((a, b) => rank(a[0]) - rank(b[0]));
}
