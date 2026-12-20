import type { LifeEducationPost } from "../../postTypes";
import { PostFigure } from "../../../components/PostFigure";
import { GradeTrackerEmbed } from "../../../components/grade-tracker/GradeTrackerEmbed";
import { metadata } from "./meta";
import bodyImage1 from "./images/body-image-1.webp";
import bodyImage2 from "./images/body-image-2.webp";
import bodyImage3 from "./images/body-image-3.webp";
import bodyImage4 from "./images/body-image-4.webp";

const post: LifeEducationPost = {
  ...metadata,
  body: (
    <>
      <p>I think a great deal of what we say about grades is bullshit. I understand why we need grades, and I think they can be useful. I&#39;ve spent a considerable amount of time designing a grading system for my own students. But the arguments about grading often sound as though we&#39;re trying to defend something we haven&#39;t been particularly honest about in the first place.</p>

      <p>What does a D certify? What does an A certify? What does it mean when a change in grading policy leads to more students passing? Those are three different questions, and I don&#39;t think the people arguing for harder grades or the people arguing for easier grades have adequately answered them.</p>

      <p>Rather than argue about a hypothetical classroom, I want to show you something I built for a real one. You can play with the numbers yourself.</p>

      <h2>The system I built</h2>

      <p>I teach high school, and I had considerable freedom in designing my course. The school established the grading categories and their respective weights. Unfortunately, we didn&#39;t get the percentages until after the school year had started, which was a problem for me because I was designing backward from a fixed number of points. Once I had the percentages, I could finish the design.</p>

      <p>Here is the current (Q3) point distribution. My classroom observations come from Q2, when the summatives were weighted differently:</p>

      <div className="aqr-article-table" role="region" aria-label="Quarter 3 point distribution" tabIndex={0}>
        <table aria-label="Quarter 3 point distribution">
          <thead><tr><th scope="col">Category</th><th scope="col">Assignments</th><th scope="col">Points that count</th><th scope="col">Share of tracker total</th></tr></thead>
          <tbody>
            <tr><td>Classwork / Learning Catchers</td><td>Eight at 320 points each; best five count</td><td>1,600</td><td>40%</td></tr>
            <tr><td>Formative assessments</td><td>Four at 150 points each</td><td>600</td><td>15%</td></tr>
            <tr><td>Summative assessments</td><td>Six at 300 points each</td><td>1,800</td><td>45%</td></tr>
            <tr><td><strong>Total</strong></td><td><strong>18 assignment opportunities</strong></td><td><strong>4,000</strong></td><td><strong>100%</strong></td></tr>
          </tbody>
        </table>
      </div>

      <p>To pass with a D in this model, a student needs 2,400 points. An A starts at 3,600. The tracker includes the whole quarter, including work that hasn&#39;t been assigned yet. A student can enter actual scores and then explore possible future scores without confusing the two.</p>

      <p>I thought it was important that students could do that. I&#39;ve taken a ridiculous number of college courses over the years, enough coursework for two bachelor&#39;s degrees, three master&#39;s degrees, and a great deal more. In my experience, the instructor told us what the assignments were, how much they counted, and how the final grade would be calculated. We could plan accordingly. In the high school where I work, I&#39;ve found that starting from a preserved point total appears to be unusual.</p>

      <p>I haven&#39;t established how widespread that is across high schools. But here&#39;s my conjecture: a fair amount of what we call flexibility in grading is simply leaving important parts of the grading system to be decided as we go. If a 100-point test is part of a 500-point course, it represents 20% of the grade. Add another 500 points of assignments and the same test represents 10%. Even with fixed category weights, the influence of individual assignments within a category can change as work is added. There may be good instructional reasons to change a plan, but the effect on a student&#39;s grade should be visible.</p>

      <p>The point of my tracker is to make my decisions visible enough that you can disagree with them.</p>

      <PostFigure src={bodyImage1} alt="A teacher in an empty classroom plans assignments under Classwork, Formatives and Summatives headings." />

      <h2>The line was Submit</h2>

      <p>Our grading environment includes a 50% minimum. There was disagreement in the building over what that meant for an assignment that was never submitted. Some people understood it to mean that even missing work should receive 50%. I understood the boundary differently, and I built my course around it: if you submit an assessment and earn less than half the points, you get half. If you never submit it, you get zero. That&#39;s how I administered the floor in this classroom; I&#39;m not claiming that I&#39;ve settled every interpretation of district policy.</p>

      <p>If a student took the time to type "go fuck yourself" in every answer box, I&#39;d actually be impressed. And I&#39;d absolutely give them the 50%.</p>

      <p>I&#39;ve taught my students that if they don&#39;t know an answer, they can type "IDK," submit the assignment, and come back to it later. Literally one character satisfies the required text field. Choosing any answer satisfies a multiple-choice question. That&#39;s how low the procedural hurdle is.</p>

      <p>I&#39;m not asking them to convince me they&#39;re trying. I&#39;m giving them a starting point from which they can improve.</p>

      <p>I set the line at a clear action: submit something. I assumed it would be an almost insignificant requirement. The form was there, the student had time in class, and I could help if they needed help. Once there was a submission, we had something to respond to, correct, and build on.</p>

      <p>It took much of two quarters before many students got across that line. A counselor I spoke with near the end of the quarter made an observation that has stuck with me: consider what it means that we&#39;ve had to teach students to press Submit. That&#39;s a necessary step in the process, but what a remarkably low bar for the process to have reached.</p>

      <PostFigure src={bodyImage2} alt="A student touches the green Submit button on a laptop showing a mostly empty assignment." />

      <p>There were plenty of students who submitted serious work and learned from feedback. There were also students who discovered how to accumulate enough points to pass while doing considerably less work, and students who still didn&#39;t pass. I don&#39;t have a verified breakdown of those groups, and a submission count alone wouldn&#39;t tell me why a particular student struggled. What I do know is that the act of handing in work, which I expected to be a minor procedural step, ended up being a substantial part of the instructional effort.</p>

      <p>What does it mean to describe a requirement that modest as inequitable? If a student can&#39;t get to the assignment, has a language or accessibility barrier, or doesn&#39;t know how to submit it, we have a practical problem to solve. Help the student. Make the opportunity accessible. But if we&#39;ve removed those barriers, what is the educational argument for moving the line all the way down to receiving half credit without submitting anything?</p>

      <h2>Play with the numbers</h2>

      <p>Here is the current point distribution, reproduced without any student records. Start by setting the What If score for every assignment to exactly half its possible points. This is a hypothetical forecast, not a real student&#39;s grade. In my classroom it assumes that the student submits every assignment and receives at least the floor; simply leaving an assignment missing would earn zero.</p>

      <p>The result is 2,000 points out of 4,000, or 50%.</p>

      <p>Now give the final Catcher, C8, all 320 points. In Q2, this was a quarter-end reflection. Genuine completion earned full credit, regardless of whether a student&#39;s opinions were favorable. Applying that same example to the current model, the hypothetical grade moves to 54%.</p>

      <p>Complete two other Catchers at full credit and leave every other score at half. The student now has 2,480 points, or 62%. That&#39;s a passing grade. Only three of the 18 assignment scores rose above the floor. Some of the Catchers ask students for evidence or explanations, so completing them properly isn&#39;t literally the same as pressing Submit on an empty assessment. But the remaining assessments in this example need provide no credit above the floor.</p>

      <p>You can get there another way. Leave C8 at full credit, earn 300 on S6, and earn 240 on S1 (90 points above the floor). You have exactly 2,400 points. There&#39;s nothing wrong with concentrating effort on work that produces the largest improvement. The question is what that particular combination demonstrates about the student&#39;s learning.</p>

      <div className="aqr-article-table" role="region" aria-label="What If scenarios and projected grades" tabIndex={0}>
        <table aria-label="What If scenarios and projected grades">
          <thead><tr><th scope="col">What If scenario</th><th scope="col">Counted points</th><th scope="col">Projected grade</th></tr></thead>
          <tbody>
            <tr><td>Every score at half credit</td><td>2,000</td><td>50%</td></tr>
            <tr><td>C8 at full credit, everything else at half</td><td>2,160</td><td>54%</td></tr>
            <tr><td>Two Catchers at full credit, everything else at half</td><td>2,320</td><td>58%</td></tr>
            <tr><td>C8 and two other Catchers at full credit, everything else at half</td><td>2,480</td><td>62%</td></tr>
            <tr><td>C8 and S6 at full credit, plus 240 points on S1</td><td>2,400</td><td>60%</td></tr>
          </tbody>
        </table>
      </div>

      <GradeTrackerEmbed />

      <p>Use the tracker above to change any of the 18 scores, reset the model, or try one of the example paths. If you would rather work with the full spreadsheet, <a href="/grade-tracker/AQR_Q2_Grade_Tracker.xlsx" download="AQR_Q3_Grade_Tracker.xlsx">download a generic copy of the Q3 AQR Grade Tracker</a>. You can enter actual points in one column and explore a different outcome in the What If column. There is also a <a href="/grade-tracker/AQR_Q2_Interactive_Grade_Tracker.html">standalone interactive version</a>.</p>

      <p>If you&#39;re interested in how I introduce the tracker to students, the <a href="https://appliedquantitativereasoning.com/grade-tracker">AQR student grade-tracker page</a> and <a href="https://youtu.be/amafhrOgCcQ">short instructional video</a> show the same Q3 version.</p>

      <p>Try it with an A in mind, too. If every counted assignment were at full credit except for one 300-point summative, which received the 50% floor, the result would still be 96.25%. A student who had done excellent work elsewhere could effectively skip that assessment by submitting something very poor and accepting the floor. I watched strong students make decisions along these lines. The arithmetic doesn&#39;t tell us whether they already knew what was being assessed, didn&#39;t have time for it, or simply decided it was a poor use of their remaining effort.</p>

      <p>That&#39;s why I don&#39;t think this is a story exclusively about struggling students. The rules apply across the entire grading spectrum. Students have always been able to play the numbers game. The 50% floor changes the numbers in that game.</p>

      <p>The model uses the standard assignment points and excludes optional bonus credit. It is a projection through the course tracker, not a reconstruction of any identified student&#39;s official gradebook record.</p>

      <h2>I teach them to play the game</h2>

      <p>I tell students to use the tracker to decide what they want and figure out the most efficient way to get there. Some want an A. Some want to pass. Some are in a position where they need to catch up and can&#39;t do everything at once. That&#39;s quantitative reasoning. It involves identifying a goal, recognizing the constraints, comparing the available options, and choosing what to do next.</p>

      <p>I used exactly this kind of decision-making in college, long before I&#39;d encountered a 50% minimum. If I knew I could score 30% on a final and still get an A in the course, I didn&#39;t spend much time worrying about that final. I concentrated my effort where it would make a difference.</p>

      <p>Telling students to do their best on everything sounds admirable until you consider that they have finite time and competing priorities. It pretends there are no trade-offs.</p>

      <p>The grade tracker is a decision-making model. Identifying a goal, evaluating your options, and deciding where to invest your time is a capability I actively want my students to develop.</p>

      <p>The 50% floor changes the mathematics of those decisions. It doesn&#39;t change the value of being able to make them.</p>

      <PostFigure src={bodyImage3} alt="A thoughtful student uses a calculator and a checklist headed Goal: D, with three items checked and a clock nearby." />

      <p>I encourage them to learn, too. I want students to become more capable and independent. But if a student&#39;s goal is to pass, and their chosen path fulfills the rules I established, I&#39;m not going to pretend that they have a moral obligation to maximize every single assignment. If they could legitimately finish the quarter early and spend the rest of it in Hawaii, good for them. As far as earning the grade is concerned, they did what the system required. Attendance rules and other school obligations are a separate matter.</p>

      <p>Some educators object to the results of a generous grading system and respond with additional failure conditions. For example, a student might have accumulated passing points but be told that missing a required summative means they fail anyway. There can be a good reason to require particular evidence before granting credit. I would want to know what evidence matters and why, and I would want that requirement to be part of the design from the beginning. If the point system produces a passing result and we don&#39;t believe the student should pass, we should examine the point system. Adding an unrelated veto leaves the original problem intact.</p>

      <h2>What are we calling equity?</h2>

      <p>I&#39;m sympathetic to making a failed test recoverable. Students shouldn&#39;t be left with no realistic way back from an early mistake.</p>

      <p>I let students resubmit their assessments as many times as they like, and I give them feedback each time. The goal isn&#39;t to make them dependent on revision. It&#39;s to help them get better at doing things right the first time. And they are getting better.</p>

      <p>Most students don&#39;t go back and correct their work. That&#39;s their choice. But the opportunity is there.</p>

      <p>I&#39;m also sympathetic to designing courses and assessments so that a student&#39;s ability to demonstrate understanding isn&#39;t unnecessarily constrained by their circumstances.</p>

      <p>But if changing the scoring rules results in more passing grades, that alone tells me nothing about whether more students learned. Lowering a threshold can make it easier for people to cross it. Maybe that&#39;s exactly the outcome we want. If so, let&#39;s say so.</p>

      <p>A 2025 report based on a nationally representative survey of public school teachers found that at least a quarter reported having a minimum-grade policy of some kind at their school or district. The details vary. The existence of the policy is one question; its effects on learning, motivation, and access are others. (<a href="https://fordhaminstitute.org/national/research/equitable-grading-through-eyes-teachers">Survey and report</a>.)</p>

      <p>I would argue that the word <em>equity</em> ought to require us to explain which barrier we&#39;re addressing, what opportunity we&#39;re making more available, and what we expect to happen as a result. I am willing to argue about all three. What I want to know is whether the intended result of a 50% floor is the passing path you&#39;ve just calculated. If it is, what do you think that passing grade certifies? If it isn&#39;t, how would you change the system so it does what you intended?</p>

      <h2>I&#39;d make a D easy to get</h2>

      <p>This is where I part company with some of the people arguing for harder grades. Given the choices available in a conventional high school, I would be inclined to make a D fairly accessible. I would define it honestly: a student took part constructively, attempted the assessments, and made a sustained effort to learn. The student might still have done very poorly on the tests. I wouldn&#39;t pretend that the resulting D certifies proficiency.</p>

      <p>Students arrive in our classrooms with vastly different capabilities, prior experiences, and support needs. An equally difficult demand for every student doesn&#39;t resolve the hard question of what we want course credit to mean, what different educational pathways should provide, or what a common diploma can honestly certify. Those questions deserve explicit answers instead of being buried inside a calculation.</p>

      <p>I&#39;d like the rest of the grade scale to become considerably more meaningful. A strong grade should require evidence of strong learning that cannot simply be replaced by accumulating enough participation or completion points. We would have to decide what that evidence looks like, give students reasonable ways to demonstrate it, and explain those criteria before they start. A student can have an honest passing grade without that grade serving as proof of readiness for the next course.</p>

      <PostFigure src={bodyImage4} alt="A young person independently measures and marks a board for a wooden shelf." />

      <p>This isn&#39;t a proposal for the way I intend to educate my own children. It&#39;s an attempt to make a workable system within a conventional school more honest. The reason it belongs here is that education has to mean actual capability. A school can use grades to report something useful about learning. A grade doesn&#39;t, by itself, prove that learning happened.</p>

      <h2>What would you build?</h2>

      <p>I didn&#39;t have someone standing over me dictating every assignment. I made most of the choices you can see in this tracker. I spent a great deal of time on them, gave my students a way to work with the numbers, and still ended up with results that raise uncomfortable questions.</p>

      <p>I&#39;m not interested in curing a bad grade system by making school arbitrarily more difficult. I&#39;m interested in a grading system that encourages students to learn, permits them to make intelligent decisions about their own time, and tells us the truth about what they&#39;ve done.</p>

      <p>So play with the tracker. Find the easiest path to a D. Find the easiest path to an A. Try another set of rules in your own copy. If you&#39;re an advocate for a 50% floor, show me where you think I&#39;ve applied it badly. If you&#39;re against it, show me how your alternative allows a student to recover without obscuring what that student has actually learned. And if you think passing ought to mean something specific, tell me what that is and how a student could demonstrate it.</p>

      <p>I&#39;m seriously asking. <a href="/contact">Send me the grading system you would build, and tell me what each grade would mean.</a></p>
    </>
  ),
};

export default post;
