-------------------------- MODULE WaitingDelivery --------------------------
(* What a person wrote to a busy agent on their machine, from the moment it waits in kira to the  *)
(* moment it is typed: packages/board/src/CodeWaiting.ts (claim, putBack, remove),                *)
(* apps/server/src/MachineWaiting.ts (send, deliver), apps/server/src/Relay.ts (a question and    *)
(* its answer, by number) and apps/connector/src/Delivering.ts (the names of what was typed).     *)
(* Lines drop, the server restarts, the connector restarts, and time passes, at any step.         *)
EXTENDS Integers, FiniteSets, TLC

CONSTANTS
  Messages,
  Tries,            \* how many times anything is sent in all: 1..n
  MaxTime,
  SayWait,          \* SAY_WAIT: how long a machine is given to answer
  UnsureAfter,      \* UNSURE_AFTER: how long a claimed message is on its way
  NumbersStartOver, \* a restarted relay numbers its questions from the first again
  ClaimReadsAgain,  \* a claim goes by the message as it is then, not as it was when it was picked
  NamesKept         \* the connector remembers what it typed

VARIABLES
  now,
  place,    \* where a message is: "unwritten", "kira", "delivered", "takenBack"
  sendingAt, \* when it was claimed, 0 when it is not: then it is shown as maybe sent
  tries,
  count,    \* the last number the relay gave a question
  up,       \* the machine's line
  wire,     \* what was handed to the line and not yet read by the connector
  back,     \* answers on their way back
  names,    \* what the connector knows of a name: "none", "unsure", "typed"
  typing,   \* what it is typing now
  typed,    \* how many times the agent was typed each message
  again,    \* those its person sent again while they were shown as maybe sent
  cleanly,  \* those taken back while they were shown as waiting
  crashed   \* the connector was restarted

vars == <<now, place, sendingAt, tries, count, up, wire, back, names, typing, typed, again,
          cleanly, crashed>>

Free == [phase |-> "free"]
Done == [phase |-> "done"]
Live(t) == tries[t].phase \in {"picked", "asked"}

Init ==
  /\ now = 1
  /\ place = [m \in Messages |-> "unwritten"]
  /\ sendingAt = [m \in Messages |-> 0]
  /\ tries = [t \in Tries |-> Free]
  /\ count = 0
  /\ up = TRUE
  /\ wire = {}
  /\ back = {}
  /\ names = [m \in Messages |-> "none"]
  /\ typing = {}
  /\ typed = [m \in Messages |-> 0]
  /\ again = {}
  /\ cleanly = {}
  /\ crashed = FALSE

(* ---- its person, and the board ---- *)

Write(m) ==
  /\ place[m] = "unwritten"
  /\ place' = [place EXCEPT ![m] = "kira"]
  /\ UNCHANGED <<now, sendingAt, tries, count, up, wire, back, names, typing, typed, again,
                 cleanly, crashed>>

Claimable(m) == sendingAt[m] = 0 \/ now - sendingAt[m] >= UnsureAfter

TakeBack(m) ==
  /\ place[m] = "kira"
  /\ Claimable(m)
  /\ place' = [place EXCEPT ![m] = "takenBack"]
  /\ cleanly' = IF sendingAt[m] = 0 THEN cleanly \cup {m} ELSE cleanly
  /\ UNCHANGED <<now, sendingAt, tries, count, up, wire, back, names, typing, typed, again, crashed>>

\* the agent rests (byItself), or its person presses Send
Pick(t, m, how) ==
  /\ tries[t] = Free
  /\ \A earlier \in Tries: earlier < t => tries[earlier] # Free
  /\ place[m] = "kira"
  /\ how = "byItself" => sendingAt[m] = 0
  /\ tries' = [tries EXCEPT ![t] =
       [phase |-> "picked", m |-> m, how |-> how, before |-> sendingAt[m]]]
  /\ UNCHANGED <<now, place, sendingAt, count, up, wire, back, names, typing, typed, again,
                 cleanly, crashed>>

Send(t) ==
  /\ tries[t].phase = "picked"
  /\ LET m == tries[t].m
         how == tries[t].how
         before == IF ClaimReadsAgain THEN sendingAt[m] ELSE tries[t].before
         number == IF NumbersStartOver THEN count + 1 ELSE t
     IN
       IF \/ place[m] # "kira"
          \/ ~Claimable(m)
          \/ ClaimReadsAgain /\ how = "byItself" /\ sendingAt[m] # 0
       THEN /\ tries' = [tries EXCEPT ![t] = Done]
            /\ UNCHANGED <<sendingAt, count, wire, again>>
       ELSE IF ~up
       THEN \* never handed over: put back as it was
            /\ tries' = [tries EXCEPT ![t] = Done]
            /\ sendingAt' = [sendingAt EXCEPT ![m] = before]
            /\ UNCHANGED <<count, wire, again>>
       ELSE /\ tries' = [tries EXCEPT ![t] =
                 [phase |-> "asked", m |-> m, before |-> before, at |-> now, number |-> number]]
            /\ sendingAt' = [sendingAt EXCEPT ![m] = now]
            /\ count' = number
            /\ wire' = wire \cup {[t |-> t, number |-> number, m |-> m]}
            /\ again' = IF how = "pressed" /\ sendingAt[m] # 0 THEN again \cup {m} ELSE again
  /\ UNCHANGED <<now, place, up, back, names, typing, typed, cleanly, crashed>>

\* an answer settles whatever question has its number now, or nothing
Hear(answer) ==
  /\ up
  /\ answer \in back
  /\ back' = back \ {answer}
  /\ LET asked == {t \in Tries: tries[t].phase = "asked" /\ tries[t].number = answer.number}
     IN IF asked = {}
        THEN UNCHANGED <<place, sendingAt, tries>>
        ELSE LET t == CHOOSE each \in asked: TRUE
                 m == tries[t].m
             IN /\ tries' = [tries EXCEPT ![t] = Done]
                /\ place' = IF answer.outcome = "sent" /\ place[m] = "kira"
                            THEN [place EXCEPT ![m] = "delivered"] ELSE place
                /\ sendingAt' = IF answer.outcome = "turnedAway"
                                THEN [sendingAt EXCEPT ![m] = tries[t].before] ELSE sendingAt
  /\ UNCHANGED <<now, count, up, wire, names, typing, typed, again, cleanly, crashed>>

GiveUp(t) ==
  /\ tries[t].phase = "asked"
  /\ now - tries[t].at >= SayWait
  /\ tries' = [tries EXCEPT ![t] = Done]
  /\ UNCHANGED <<now, place, sendingAt, count, up, wire, back, names, typing, typed, again,
                 cleanly, crashed>>

(* ---- the machine's connector ---- *)

Begin(say) ==
  /\ say \in wire
  /\ wire' = wire \ {say}
  /\ IF NamesKept /\ names[say.m] # "none"
     THEN /\ back' = back \cup {[t |-> say.t, number |-> say.number,
                 outcome |-> IF names[say.m] = "typed" THEN "sent" ELSE "failed"]}
          /\ UNCHANGED <<names, typing>>
     ELSE /\ names' = [names EXCEPT ![say.m] = "unsure"]
          /\ typing' = typing \cup {say}
          /\ UNCHANGED back
  /\ UNCHANGED <<now, place, sendingAt, tries, count, up, typed, again, cleanly, crashed>>

\* typed; turned away (busy, or asking something); or it is not known, and it may be typed
End(say, outcome, put) ==
  /\ say \in typing
  /\ outcome = "sent" => put = 1
  /\ outcome = "turnedAway" => put = 0
  /\ typing' = typing \ {say}
  /\ typed' = [typed EXCEPT ![say.m] = @ + put]
  /\ names' = [names EXCEPT ![say.m] =
       CASE outcome = "sent" -> "typed" [] outcome = "turnedAway" -> "none" [] OTHER -> "unsure"]
  /\ back' = back \cup {[t |-> say.t, number |-> say.number, outcome |-> outcome]}
  /\ UNCHANGED <<now, place, sendingAt, tries, count, up, wire, again, cleanly, crashed>>

(* ---- what goes wrong ---- *)

Ended == [t \in Tries |-> IF Live(t) THEN Done ELSE tries[t]]
Unanswered == [t \in Tries |-> IF tries[t].phase = "asked" THEN Done ELSE tries[t]]

Drop ==
  /\ up
  /\ up' = FALSE
  /\ tries' = Unanswered
  /\ UNCHANGED <<now, place, sendingAt, count, wire, back, names, typing, typed, again, cleanly,
                 crashed>>

Reconnect ==
  /\ ~up
  /\ up' = TRUE
  /\ UNCHANGED <<now, place, sendingAt, tries, count, wire, back, names, typing, typed, again,
                 cleanly, crashed>>

\* what was on a line that went may have arrived or not
Lose ==
  /\ ~up
  /\ \/ \E say \in wire: wire' = wire \ {say} /\ UNCHANGED back
     \/ \E answer \in back: back' = back \ {answer} /\ UNCHANGED wire
  /\ UNCHANGED <<now, place, sendingAt, tries, count, up, names, typing, typed, again, cleanly,
                 crashed>>

\* a deploy, or an object put to sleep: its memory goes, and a sleeping one keeps its lines
ServerRestarts ==
  /\ tries' = Ended
  /\ count' = 0
  /\ UNCHANGED <<now, place, sendingAt, up, wire, back, names, typing, typed, again, cleanly, crashed>>

ConnectorRestarts ==
  /\ ~crashed
  /\ crashed' = TRUE
  /\ up' = FALSE
  /\ tries' = Unanswered
  /\ wire' = {}
  /\ back' = {}
  /\ typing' = {}
  /\ names' = [m \in Messages |-> "none"]
  /\ \E went \in SUBSET {say.m: say \in typing}:
       typed' = [m \in Messages |-> typed[m] + IF m \in went THEN 1 ELSE 0]
  /\ UNCHANGED <<now, place, sendingAt, count, again, cleanly>>

\* a question is given up on time
Tick ==
  /\ now < MaxTime
  /\ \A t \in Tries: tries[t].phase = "asked" => now - tries[t].at < SayWait
  /\ now' = now + 1
  /\ UNCHANGED <<place, sendingAt, tries, count, up, wire, back, names, typing, typed, again,
                 cleanly, crashed>>

Next ==
  \/ \E m \in Messages: Write(m) \/ TakeBack(m)
  \/ \E t \in Tries, m \in Messages, how \in {"byItself", "pressed"}: Pick(t, m, how)
  \/ \E t \in Tries: Send(t) \/ GiveUp(t)
  \/ \E answer \in back: Hear(answer)
  \/ \E say \in wire: Begin(say)
  \/ \E say \in typing, outcome \in {"sent", "turnedAway", "failed"}, put \in {0, 1}:
       End(say, outcome, put)
  \/ Drop \/ Reconnect \/ Lose \/ ServerRestarts \/ ConnectorRestarts \/ Tick

Spec == Init /\ [][Next]_vars

\* which message is which makes no difference: half the states to look at
SameEither == Permutations(Messages)

(* ---- what kira promises ---- *)

\* Typed twice only when its person sent one again that was shown as maybe sent, to a connector
\* restarted since, which no longer knows what it typed.
TypedOnce == \A m \in Messages: typed[m] > 1 => m \in again /\ crashed

\* One kira says the agent has, it has.
NotLost == \A m \in Messages: place[m] = "delivered" => typed[m] > 0

\* One that may have been typed is never shown as still waiting.
ShownAsMaybeSent == \A m \in Messages: place[m] = "kira" /\ typed[m] > 0 => sendingAt[m] # 0

\* One taken back while it was shown as waiting is never typed.
TakenBackIsNotTyped == \A m \in cleanly: typed[m] = 0
=============================================================================
